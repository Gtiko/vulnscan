/**
 * Repository scanning functionality
 */

import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';
import { exec } from 'child_process';
import { promisify } from 'util';
import { Repository, RepositoryScanResult, RepositoryScanOptions, Vulnerability, DockerImage } from './types';
import { VulnerabilityChecker } from './vulnerability-checker';
import { NpmAuditor } from './npm-auditor';
import { InteractiveHandler, InteractiveChoices } from './interactive';
import { GitHandler } from './git-handler';
import { Logger } from './logger';

const execAsync = promisify(exec);

export class RepositoryScanner {
  private vulnerabilityChecker: VulnerabilityChecker;
  private npmAuditor: NpmAuditor;
  private interactiveHandler: InteractiveHandler;
  private gitHandler: GitHandler;
  private logger: Logger;

  constructor(vulnerabilityChecker: VulnerabilityChecker, logger: Logger) {
    this.vulnerabilityChecker = vulnerabilityChecker;
    this.npmAuditor = new NpmAuditor(logger);
    this.interactiveHandler = new InteractiveHandler(logger);
    this.gitHandler = new GitHandler(logger);
    this.logger = logger;
  }

  private loadRepositoriesFromFile(file: string): Repository[] {
    try {
      const data = fs.readFileSync(file, 'utf8');
      return JSON.parse(data);
    } catch (error) {
      this.logger.error(`Failed to load repositories from file: ${file}`, error);
      return [];
    }
  }

  public async scanRepositories(options: RepositoryScanOptions): Promise<RepositoryScanResult[]> {
    const repositories = options.repositories || this.loadRepositoriesFromFile(options.repositoriesFile || 'repositories.json');
    const maxConcurrent = options.maxConcurrent || 3;
    const autoUpdate = options.autoUpdate || false;
    const backup = options.backup !== false;
    const interactive = options.interactive || false;

    this.logger.info(`Starting scan of ${repositories.length} repositories`);

    const results: RepositoryScanResult[] = [];

    // Process repositories in batches
    for (let i = 0; i < repositories.length; i += maxConcurrent) {
      const batch = repositories.slice(i, i + maxConcurrent);
      const batchPromises = batch.map(repo => this.scanSingleRepository(repo, autoUpdate, backup, interactive));

      const batchResults = await Promise.allSettled(batchPromises);

      batchResults.forEach((result, index) => {
        if (result.status === 'fulfilled') {
          results.push(result.value);
        } else {
          const repo = batch[index];
          results.push({
            repository: repo,
            vulnerabilities: [],
            dockerImages: [],
            errors: [`Failed to scan repository: ${result.reason}`],
            scanTime: new Date()
          });
        }
      });
    }

    // Handle interactive mode if enabled
    if (interactive && results.length > 0) {
      await this.handleInteractiveMode(results);
    }

    return results;
  }

  private async handleInteractiveMode(results: RepositoryScanResult[]): Promise<void> {
    try {
      // Aggregate all vulnerabilities and Docker images across all repositories
      const allVulnerabilities: Vulnerability[] = [];
      const allDockerImages: DockerImage[] = [];

      results.forEach(result => {
        allVulnerabilities.push(...result.vulnerabilities);
        allDockerImages.push(...result.dockerImages);
      });

      if (allVulnerabilities.length === 0 && allDockerImages.length === 0) {
        console.log('\n✅ No vulnerabilities or Docker updates found. All good!');
        return;
      }

      // Get user choices
      const choices = await this.interactiveHandler.promptForUpdates(allVulnerabilities, allDockerImages);

      // Process updates based on choices
      for (const result of results) {
        if (result.repository.type === 'local') {
          const repoPath = result.repository.path || result.repository.url;

          if (choices.updateDockerImages && result.dockerImages.length > 0) {
            console.log(`\n🐳 Updating Docker images in ${result.repository.name}...`);
            await this.updateDockerImagesInRepo(repoPath, result.dockerImages, choices.backup);
          }

          if (choices.updateNpmPackages && result.vulnerabilities.length > 0) {
            console.log(`\n📦 Updating npm packages in ${result.repository.name}...`);
            await this.updateNpmPackagesInRepo(repoPath, choices.backup, choices.force);
          }

          // Create pull request if requested
          if (choices.createPullRequest && (choices.updateDockerImages || choices.updateNpmPackages)) {
            console.log(`\n🔀 Creating pull request for ${result.repository.name}...`);
            const prUrl = await this.gitHandler.createPullRequest(repoPath, {
              branchName: choices.branchName!,
              prTitle: choices.prTitle!,
              prDescription: choices.prDescription!
            });

            if (prUrl) {
              console.log(`\n🎉 Pull request created successfully!`);
              console.log(`📎 PR URL: ${prUrl}`);
              console.log(`✨ You can view and merge the PR at the link above!`);
            } else {
              console.log(`\n📋 Branch "${choices.branchName}" pushed to remote.`);
              console.log(`💡 Please create a pull request manually.`);
              console.log(`🔗 To enable automatic PR creation, install GitHub CLI (gh) or set GITHUB_TOKEN environment variable.`);
            }
          }
        }
      }

      // Close interactive handler
      this.interactiveHandler.close();

    } catch (error) {
      this.logger.error('Interactive mode failed', error);
      this.interactiveHandler.close();
      throw error;
    }
  }

  private async updateDockerImagesInRepo(repoPath: string, dockerImages: DockerImage[], backup?: boolean): Promise<void> {
    try {
      // Update Docker images
      await this.vulnerabilityChecker.updateDockerImages(dockerImages, backup);

      // Find and update Dockerfiles
      const dockerfiles = this.findDockerfiles(repoPath);
      for (const dockerfile of dockerfiles) {
        const dockerfilePath = path.join(repoPath, dockerfile);
        this.vulnerabilityChecker.updateDockerfile(dockerfilePath, dockerImages);
      }

      console.log(`✅ Updated ${dockerImages.length} Docker images`);
    } catch (error) {
      console.error(`❌ Failed to update Docker images: ${error}`);
    }
  }

  private async updateNpmPackagesInRepo(repoPath: string, backup?: boolean, force?: boolean): Promise<void> {
    try {
      // Run npm audit fix
      const success = await this.npmAuditor.auditFix(repoPath, force || false);
      if (success) {
        console.log(`✅ Fixed npm vulnerabilities`);
      } else {
        console.log(`⚠️ Some npm vulnerabilities could not be fixed automatically`);
      }
    } catch (error) {
      console.error(`❌ Failed to fix npm vulnerabilities: ${error}`);
    }
  }

  private async scanSingleRepository(
    repository: Repository,
    autoUpdate?: boolean,
    backup?: boolean,
    interactive?: boolean
  ): Promise<RepositoryScanResult> {
    const scanTime = new Date();
    const errors: string[] = [];

    try {
      this.logger.info(`Scanning repository: ${repository.name}`);

      let repoPath: string;

      if (repository.type === 'local') {
        repoPath = repository.path || repository.url;
        if (!fs.existsSync(repoPath)) {
          throw new Error(`Local repository path does not exist: ${repoPath}`);
        }
      } else {
        repoPath = await this.cloneRepository(repository);
      }

      // Find Dockerfiles in the repository
      const dockerfiles = this.findDockerfiles(repoPath);

      let allVulnerabilities: any[] = [];
      let allDockerImages: any[] = [];

      // Always run npm audit for vulnerability checking
      try {
        this.logger.info(`Running npm audit in ${repository.name}`);
        const npmVulnerabilities = await this.npmAuditor.auditProject(repoPath);
        allVulnerabilities = allVulnerabilities.concat(npmVulnerabilities);
      } catch (error) {
        this.logger.error(`npm audit failed in ${repository.name}`, error);
        errors.push(`npm audit failed: ${error}`);
      }

      if (dockerfiles.length === 0) {
        this.logger.warn(`No Dockerfiles found in repository ${repository.name}`);
        errors.push('No Dockerfiles found');
      } else {
        this.logger.info(`Found ${dockerfiles.length} Dockerfile(s) in ${repository.name}`);

        // Scan each Dockerfile
        for (const dockerfile of dockerfiles) {
          try {
            const dockerfilePath = path.join(repoPath, dockerfile);

            // Primary: Check npm vulnerabilities (npm audit)
            try {
              this.logger.info(`Running npm audit in ${dockerfile}`);
              const npmVulnerabilities = await this.npmAuditor.auditProject(repoPath);
              allVulnerabilities = allVulnerabilities.concat(npmVulnerabilities);
            } catch (error) {
              const errorMessage = error instanceof Error ? error.message : String(error);
              this.logger.warn(`npm audit failed for ${dockerfile}`, error);
              errors.push(`npm audit failed for ${dockerfile}: ${errorMessage}`);
            }

            // Secondary: Check vulnerabilities (WhiteSource)
            try {
              this.logger.info(`Checking WhiteSource for ${dockerfile}`);
              const vulnerabilities = await this.vulnerabilityChecker.checkVulnerabilities();
              allVulnerabilities = allVulnerabilities.concat(vulnerabilities);
            } catch (error) {
              const errorMessage = error instanceof Error ? error.message : String(error);
              this.logger.warn(`WhiteSource check failed for ${dockerfile}`, error);
              errors.push(`WhiteSource check failed for ${dockerfile}: ${errorMessage}`);
            }

            // Check Docker images
            try {
              const dockerImages = await this.vulnerabilityChecker.checkDockerUpdates(dockerfilePath);
              allDockerImages = allDockerImages.concat(dockerImages);

              // Auto-update if requested
              if (autoUpdate) {
                try {
                  await this.vulnerabilityChecker.updateDockerImages(dockerImages, backup);
                  this.vulnerabilityChecker.updateDockerfile(dockerfilePath, dockerImages);
                } catch (error) {
                  const errorMessage = error instanceof Error ? error.message : String(error);
                  this.logger.error(`Auto-update failed for ${dockerfile}`, error);
                  errors.push(`Auto-update failed for ${dockerfile}: ${errorMessage}`);
                }
              }
            } catch (error) {
              const errorMessage = error instanceof Error ? error.message : String(error);
              this.logger.warn(`Docker image check failed for ${dockerfile}`, error);
              errors.push(`Docker image check failed for ${dockerfile}: ${errorMessage}`);
            }
          } catch (error) {
            const errorMessage = error instanceof Error ? error.message : String(error);
            this.logger.error(`Error scanning Dockerfile ${dockerfile}`, error);
            errors.push(`Error scanning ${dockerfile}: ${errorMessage}`);
          }
        }
      }

      // Clean up cloned repository
      if (repository.type !== 'local') {
        await this.cleanupRepository(repoPath);
      }

      return {
        repository,
        vulnerabilities: allVulnerabilities,
        dockerImages: allDockerImages,
        scanTime,
        errors: errors.length > 0 ? errors : undefined
      };

    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : String(error);
      this.logger.error(`Failed to scan repository ${repository.name}`, error);
      return {
        repository,
        vulnerabilities: [],
        dockerImages: [],
        scanTime,
        errors: [errorMessage]
      };
    }
  }

  private async cloneRepository(repository: Repository): Promise<string> {
    const repoName = repository.name.replace(/[^a-zA-Z0-9]/g, '_');
    const clonePath = path.join(os.tmpdir(), 'vulnscan-' + repoName);

    // Clean up any existing clone
    if (fs.existsSync(clonePath)) {
      await this.cleanupRepository(clonePath);
    }

    const branch = repository.branch || 'main';
    let cloneUrl = repository.url;

    // Handle different repository types
    switch (repository.type) {
      case 'github':
        cloneUrl = `https://github.com/${repository.url}.git`;
        break;
      case 'gitlab':
        cloneUrl = `https://gitlab.com/${repository.url}.git`;
        break;
      case 'bitbucket':
        cloneUrl = `https://bitbucket.org/${repository.url}.git`;
        break;
    }

    try {
      this.logger.info(`Cloning ${repository.name} from ${cloneUrl}`);
      await execAsync(`git clone --depth 1 --branch ${branch} ${cloneUrl} ${clonePath}`);
      return clonePath;
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : String(error);
      throw new Error(`Failed to clone repository ${repository.name}: ${errorMessage}`);
    }
  }

  private async cleanupRepository(repoPath: string): Promise<void> {
    try {
      const isWindows = process.platform === 'win32';
      const command = isWindows ? `rmdir /s /q "${repoPath}"` : `rm -rf "${repoPath}"`;
      await execAsync(command, { timeout: 10000 });
    } catch (error) {
      this.logger.warn(`Failed to cleanup repository path: ${repoPath}`, error);
    }
  }

  private findDockerfiles(repoPath: string): string[] {
    const dockerfiles: string[] = [];

    const searchDir = (dir: string) => {
      const items = fs.readdirSync(dir);

      for (const item of items) {
        const fullPath = path.join(dir, item);
        const stat = fs.statSync(fullPath);

        if (stat.isDirectory()) {
          // Skip hidden directories and common non-relevant directories
          if (!item.startsWith('.') && item !== 'node_modules' && item !== 'vendor') {
            searchDir(fullPath);
          }
        } else if (item.toLowerCase() === 'dockerfile') {
          const relativePath = path.relative(repoPath, fullPath);
          dockerfiles.push(relativePath);
        }
      }
    };

    searchDir(repoPath);
    return dockerfiles;
  }

  public generateRepositoryReport(results: RepositoryScanResult[]): string {
    const report: string[] = [];
    report.push('# Repository Vulnerability and Docker Update Report');
    report.push(`Generated: ${new Date().toISOString()}`);
    report.push(`Total Repositories Scanned: ${results.length}`);
    report.push('');

    let totalVulnerabilities = 0;
    let totalDockerUpdates = 0;

    results.forEach((result, index) => {
      report.push(`## ${index + 1}. ${result.repository.name}`);
      report.push(`**URL:** ${result.repository.url}`);
      report.push(`**Type:** ${result.repository.type}`);
      report.push(`**Scan Time:** ${result.scanTime.toISOString()}`);

      if (result.errors && result.errors.length > 0) {
        report.push('**Errors:**');
        result.errors.forEach(error => {
          report.push(`  - ${error}`);
        });
      }

      report.push('');

      // Vulnerabilities
      report.push('### Vulnerabilities Found');
      if (result.vulnerabilities.length > 0) {
        result.vulnerabilities.forEach(vuln => {
          report.push(`- **${vuln.name}** (${vuln.severity})`);
          report.push(`  - Package: ${vuln.packageName} v${vuln.currentVersion}`);
          if (vuln.fixedVersion) {
            report.push(`  - Fixed in: v${vuln.fixedVersion}`);
          }
          if (vuln.cve) {
            report.push(`  - CVE: ${vuln.cve}`);
          }
        });
        totalVulnerabilities += result.vulnerabilities.length;
      } else {
        report.push('No vulnerabilities found.');
      }
      report.push('');

      // Docker images
      report.push('### Docker Image Updates');
      if (result.dockerImages.length > 0) {
        const updatesNeeded = result.dockerImages.filter(img => img.needsUpdate);
        if (updatesNeeded.length > 0) {
          updatesNeeded.forEach(img => {
            report.push(`- **${img.name}**: ${img.currentTag} -> ${img.latestTag} (UPDATE AVAILABLE)`);
          });
          totalDockerUpdates += updatesNeeded.length;
        } else {
          report.push('All Docker images are up to date.');
        }

        report.push('');
        report.push('**All Docker Images:**');
        result.dockerImages.forEach(img => {
          report.push(`- ${img.name}:${img.currentTag}`);
        });
      } else {
        report.push('No Docker images found.');
      }

      report.push('');
      report.push('---');
      report.push('');
    });

    // Summary
    report.push('## Summary');
    report.push(`- **Total Vulnerabilities:** ${totalVulnerabilities}`);
    report.push(`- **Total Docker Updates Needed:** ${totalDockerUpdates}`);
    report.push(`- **Repositories with Issues:** ${results.filter(r => r.vulnerabilities.length > 0 || r.dockerImages.some(img => img.needsUpdate)).length}`);

    return report.join('\n');
  }
}
