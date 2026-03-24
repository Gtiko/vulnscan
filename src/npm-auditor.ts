/**
 * NPM audit integration for package vulnerability scanning
 */

import { exec } from 'child_process';
import { promisify } from 'util';
import * as fs from 'fs';
import * as path from 'path';
import { Vulnerability } from './types';
import { Logger } from './logger';

const execAsync = promisify(exec);

export interface NpmAuditResult {
  vulnerabilities?: Record<string, NpmVulnerability>;
  summary?: {
    total: number;
    critical: number;
    high: number;
    moderate: number;
    low: number;
    info: number;
  };
  // pnpm audit structure
  metadata?: {
    vulnerabilities: {
      info: number;
      low: number;
      moderate: number;
      high: number;
      critical: number;
    };
  };
}

export interface NpmVulnerability {
  name?: string;
  severity: string;
  title?: string;
  url?: string;
  via?: string[];
  effects?: string[];
  range?: string;
  nodes?: string[];
  fixAvailable?: {
    name: string;
    version: string;
    isSemVerMajor: boolean;
  };
  // pnpm audit structure
  module_name?: string;
  vulnerable_versions?: string;
  patched_versions?: string;
  recommendation?: string;
  findings?: Array<{
    version: string;
    paths: string[];
  }>;
}

export class NpmAuditor {
  private logger: Logger;

  constructor(logger: Logger) {
    this.logger = logger;
  }

  public async auditProject(projectPath: string): Promise<Vulnerability[]> {
    const packageJsonFiles = this.findPackageJsonFiles(projectPath);
    this.logger.info(`Found ${packageJsonFiles.length} package.json files in ${projectPath}`);

    if (packageJsonFiles.length === 0) {
      this.logger.info(`No package.json files found in ${projectPath}`);
      return [];
    }

    const allVulnerabilities: Vulnerability[] = [];

    for (const packageJsonPath of packageJsonFiles) {
      const dirPath = path.dirname(packageJsonPath);
      const relativePath = path.relative(projectPath, dirPath);
      const pm = this.detectPackageManager(dirPath);
      this.logger.info(`Detected package manager: ${pm} for ${relativePath || 'root'}`);

      try {
        this.logger.info(`Running ${pm} audit in ${relativePath || 'root'}`);

        const command = pm === 'pnpm' ? 'pnpm audit --json' : 'npm audit --json';
        const { stdout } = await execAsync(command, {
          cwd: dirPath,
          timeout: 30000
        });

        this.logger.info(`${pm} audit raw output length: ${stdout.length} characters`);
        const auditResult = JSON.parse(stdout) as NpmAuditResult;
        this.logger.info(`${pm} audit parsed vulnerabilities count: ${Object.keys(auditResult.vulnerabilities || {}).length}`);
        const vulnerabilities = await this.convertToVulnerabilities(auditResult);

        vulnerabilities.forEach(vuln => {
          vuln.packageName = vuln.packageName.replace(/^root:\s*/, '');
        });

        allVulnerabilities.push(...vulnerabilities);

      } catch (error: any) {
        if (error.stdout) {
          try {
            const auditResult = JSON.parse(error.stdout) as NpmAuditResult;
            const vulnerabilities = await this.convertToVulnerabilities(auditResult);

            vulnerabilities.forEach(vuln => {
              vuln.packageName = vuln.packageName.replace(/^root:\s*/, '');
            });

            allVulnerabilities.push(...vulnerabilities);
          } catch (parseError) {
            this.logger.error(`Failed to parse ${pm} audit output for ${relativePath}`, parseError);
          }
        } else {
          this.logger.warn(`${pm} audit failed for ${relativePath}`, error);
        }
      }
    }

    return allVulnerabilities;
  }

  private findPackageJsonFiles(rootPath: string): string[] {
    const packageJsonFiles: string[] = [];

    const searchDir = (dir: string) => {
      try {
        const items = fs.readdirSync(dir);

        for (const item of items) {
          const fullPath = path.join(dir, item);
          const stat = fs.statSync(fullPath);

          if (stat.isDirectory()) {
            const excludedDirs = [
              'node_modules', 'vendor', 'dist', '.git',
              'EWF_MIGRATION', 'migration', 'backup', 'old', 'temp', 'tmp', 'archive'
            ];
            if (!item.startsWith('.') && !excludedDirs.includes(item.toLowerCase())) {
              searchDir(fullPath);
            }
          } else if (item === 'package.json') {
            packageJsonFiles.push(fullPath);
          }
        }
      } catch (error) {
        // Skip directories we can't read
      }
    };

    searchDir(rootPath);
    return packageJsonFiles;
  }

  private detectPackageManager(dirPath: string): 'npm' | 'pnpm' {
    if (fs.existsSync(path.join(dirPath, 'pnpm-lock.yaml')) ||
      fs.existsSync(path.join(dirPath, 'pnpm-workspace.yaml'))) {
      return 'pnpm';
    }
    return 'npm';
  }

  private async convertToVulnerabilities(auditResult: NpmAuditResult): Promise<Vulnerability[]> {
    const vulnerabilities: Vulnerability[] = [];

    // Handle different structures for npm vs pnpm
    let vulnEntries: [string, any][];

    if (auditResult.vulnerabilities) {
      vulnEntries = Object.entries(auditResult.vulnerabilities);
    } else {
      // pnpm audit structure - check for advisories key
      const auditData = auditResult as any;
      if (auditData.advisories && typeof auditData.advisories === 'object') {
        vulnEntries = Object.entries(auditData.advisories);
        this.logger.info(`Found pnpm advisories with ${vulnEntries.length} entries`);
      } else {
        // fallback - try direct entries
        const allEntries = Object.entries(auditResult as any);
        this.logger.info(`Total pnpm audit entries: ${allEntries.length}`);
        vulnEntries = allEntries.filter(([key, value]) => {
          const data = value as any;
          const isVuln = typeof data === 'object' && data !== null &&
            data.module_name && typeof data.module_name === 'string' &&
            data.severity && typeof data.severity === 'string';
          if (!isVuln && key !== 'actions' && key !== 'metadata' && key !== 'muted' && key !== 'advisories') {
            this.logger.info(`Filtered out entry: ${key}, type: ${typeof data}`);
          }
          return isVuln;
        });
      }
    }
    this.logger.info(`Found ${vulnEntries.length} vulnerabilities in npm audit result`);

    for (const [packageName, vulnData] of vulnEntries) {
      const data = vulnData as any;
      this.logger.info(`Processing vulnerability: ${packageName}, data: ${JSON.stringify(data).substring(0, 200)}...`);

      // Handle pnpm audit structure
      if (data.module_name) {
        const currentVersion = data.findings?.[0]?.version || 'unknown';
        const fixedVersion = data.patched_versions?.replace('>=', '') || undefined;
        const severity = data.severity || 'unknown';
        this.logger.info(`PNPM vuln - module: ${data.module_name}, severity: ${severity}`);

        const vulnerability: Vulnerability = {
          name: data.title || data.module_name,
          severity: severity.toUpperCase(),
          description: `${data.title || data.module_name} - ${severity} severity`,
          packageName: data.module_name,
          currentVersion: currentVersion,
          fixedVersion: fixedVersion,
          cve: this.extractCVEFromUrl(data.url)
        };

        vulnerabilities.push(vulnerability);
      } else {
        // Handle npm audit structure
        const currentVersion = this.extractVersionFromRange(data.range || '');

        let fixedVersion = data.fixAvailable?.version;
        if (!fixedVersion && data.range) {
          const calculatedVersion = await this.calculateFixedVersion(packageName, data.range);
          fixedVersion = calculatedVersion || undefined;
        }

        // Skip if fixed version is invalid (0.0.0)
        if (fixedVersion && (fixedVersion === '0.0.0' || fixedVersion.startsWith('0.0.0'))) {
          this.logger.warn(`Skipping invalid fixed version for ${packageName}: ${fixedVersion}`);
          fixedVersion = undefined;
        }

        const vulnerability: Vulnerability = {
          name: data.title || data.name || packageName,
          severity: data.severity.toUpperCase(),
          description: `${data.title || data.name || packageName} - ${data.severity} severity`,
          packageName: packageName,
          currentVersion: currentVersion,
          fixedVersion: fixedVersion,
          cve: this.extractCVEFromUrl(data.url)
        };

        vulnerabilities.push(vulnerability);
      }
    }

    return vulnerabilities;
  }

  private extractVersionFromRange(range: string): string {
    const match = range.match(/[<>=]+\s*v?(\d+\.\d+\.\d+)/);
    return match ? match[1] : range;
  }

  private extractCVEFromUrl(url?: string): string | undefined {
    if (url && url.includes('github.com/advisories/')) {
      const match = url.match(/GHSA-[A-Z0-9-]+/);
      return match ? match[0] : undefined;
    }
    return undefined;
  }

  public async auditFix(projectPath: string, force: boolean = false): Promise<boolean> {
    try {
      const packageJsonFiles = this.findPackageJsonFiles(projectPath);
      let overallSuccess = true;

      for (const packageJsonPath of packageJsonFiles) {
        const dirPath = path.dirname(packageJsonPath);
        const relativePath = path.relative(projectPath, dirPath);
        const pm = this.detectPackageManager(dirPath);

        // pnpm uses pnpm.overrides instead of npm overrides
        if (pm === 'npm') {
          await this.applyNpmOverrides(dirPath);
        } else {
          await this.applyPnpmOverrides(dirPath);
        }

        try {
          // Always use standard audit fix without --force to avoid modifying package.json dependencies
          if (force) {
            this.logger.warn(`WARNING: Using --force may modify package.json dependencies directly. Using standard ${pm} audit fix instead.`);
          }

          this.logger.info(`Running ${pm} audit fix in ${relativePath || 'root'}`);
          const fixCommand = pm === 'pnpm' ? 'pnpm audit --fix' : 'npm audit fix';
          await execAsync(fixCommand, {
            cwd: dirPath,
            timeout: 60000
          });

          this.logger.info(`${pm} audit fix completed successfully in ${relativePath || 'root'}`);

          try {
            this.logger.info(`Running ${pm} update in ${relativePath || 'root'}`);
            const updateCommand = pm === 'pnpm' ? 'pnpm update' : 'npm update';
            await execAsync(updateCommand, {
              cwd: dirPath,
              timeout: 60000
            });
            this.logger.info(`${pm} update completed successfully in ${relativePath || 'root'}`);
          } catch (updateError) {
            this.logger.warn(`${pm} update failed in ${relativePath}`, updateError);
          }

        } catch (error) {
          this.logger.warn(`${pm} audit fix failed for ${relativePath}`, error);
          overallSuccess = false;
        }
      }

      return overallSuccess;

    } catch (error) {
      this.logger.error(`npm audit fix failed for ${projectPath}`, error);
      return false;
    }
  }

  private async applyNpmOverrides(dirPath: string): Promise<void> {
    try {
      const packageJsonPath = path.join(dirPath, 'package.json');

      if (!fs.existsSync(packageJsonPath)) {
        return;
      }

      const packageJson = JSON.parse(fs.readFileSync(packageJsonPath, 'utf8'));

      const { stdout } = await execAsync('npm audit --json', {
        cwd: dirPath,
        timeout: 30000
      }).catch((error) => {
        return { stdout: error.stdout || '{}', stderr: '' };
      });

      const auditResult = JSON.parse(stdout || '{}');
      const vulnerabilities = auditResult.vulnerabilities || {};

      const overrides: Record<string, string> = {};
      let hasTransitiveVulns = false;

      for (const [pkgName, vuln] of Object.entries(vulnerabilities)) {
        const vulnerability = vuln as any;

        const isDirectDep =
          (packageJson.dependencies && packageJson.dependencies[pkgName]) ||
          (packageJson.devDependencies && packageJson.devDependencies[pkgName]);

        if (!isDirectDep) {
          let fixedVersion: string | null = null;

          if (vulnerability.fixAvailable && vulnerability.fixAvailable.version) {
            fixedVersion = vulnerability.fixAvailable.version;
          } else if (vulnerability.range) {
            fixedVersion = await this.calculateFixedVersion(pkgName, vulnerability.range);
          }

          if (fixedVersion && fixedVersion !== '0.0.0' && !fixedVersion.startsWith('0.0.0')) {
            overrides[pkgName] = `^${fixedVersion}`;
            hasTransitiveVulns = true;
            this.logger.info(`Adding override for transitive vulnerability: ${pkgName}@^${fixedVersion}`);
          }
        }
      }

      if (hasTransitiveVulns) {
        if (!packageJson.overrides) {
          packageJson.overrides = {};
        }

        Object.assign(packageJson.overrides, overrides);

        fs.writeFileSync(packageJsonPath, JSON.stringify(packageJson, null, 2));
        this.logger.info(`Updated package.json with ${Object.keys(overrides).length} npm overrides`);

        this.logger.info('Running npm install to apply overrides and update package-lock.json');
        await execAsync('npm install', {
          cwd: dirPath,
          timeout: 120000
        });
        this.logger.info('npm install completed - package-lock.json updated');
      }

    } catch (error) {
      this.logger.warn(`Failed to apply npm overrides for ${dirPath}`, error);
    }
  }

  private async applyPnpmOverrides(dirPath: string): Promise<void> {
    try {
      const packageJsonPath = path.join(dirPath, 'package.json');

      if (!fs.existsSync(packageJsonPath)) {
        return;
      }

      const packageJson = JSON.parse(fs.readFileSync(packageJsonPath, 'utf8'));

      const { stdout } = await execAsync('pnpm audit --json', {
        cwd: dirPath,
        timeout: 30000
      }).catch((error) => {
        return { stdout: error.stdout || '{}', stderr: '' };
      });

      const auditResult = JSON.parse(stdout || '{}');
      const vulnerabilities = auditResult.vulnerabilities || {};

      const overrides: Record<string, string> = {};
      let hasTransitiveVulns = false;

      for (const [pkgName, vuln] of Object.entries(vulnerabilities)) {
        const vulnerability = vuln as any;

        const isDirectDep =
          (packageJson.dependencies && packageJson.dependencies[pkgName]) ||
          (packageJson.devDependencies && packageJson.devDependencies[pkgName]);

        if (!isDirectDep) {
          let fixedVersion: string | null = null;

          if (vulnerability.fixAvailable && vulnerability.fixAvailable.version) {
            fixedVersion = vulnerability.fixAvailable.version;
          } else if (vulnerability.range) {
            fixedVersion = await this.calculateFixedVersion(pkgName, vulnerability.range);
          }

          // Skip invalid versions
          if (fixedVersion && fixedVersion !== '0.0.0' && !fixedVersion.startsWith('0.0.0')) {
            overrides[pkgName] = `^${fixedVersion}`;
            hasTransitiveVulns = true;
            this.logger.info(`Adding pnpm override for transitive vulnerability: ${pkgName}@^${fixedVersion}`);
          }
        }
      }

      if (hasTransitiveVulns) {
        // pnpm uses pnpm.overrides in package.json
        if (!packageJson.pnpm) {
          packageJson.pnpm = {};
        }
        if (!packageJson.pnpm.overrides) {
          packageJson.pnpm.overrides = {};
        }

        Object.assign(packageJson.pnpm.overrides, overrides);

        fs.writeFileSync(packageJsonPath, JSON.stringify(packageJson, null, 2));
        this.logger.info(`Updated package.json with ${Object.keys(overrides).length} pnpm overrides`);

        this.logger.info('Running pnpm install to apply overrides and update pnpm-lock.yaml');
        await execAsync('pnpm install', {
          cwd: dirPath,
          timeout: 120000
        });
        this.logger.info('pnpm install completed - pnpm-lock.yaml updated');
      }

    } catch (error) {
      this.logger.warn(`Failed to apply pnpm overrides for ${dirPath}`, error);
    }
  }

  private async getLatestVersionFromNpm(packageName: string): Promise<string | null> {
    try {
      const { stdout } = await execAsync(`npm view ${packageName} version`, {
        timeout: 10000
      });
      const latestVersion = stdout.trim();
      this.logger.info(`Fetched latest version for ${packageName}: ${latestVersion}`);
      return latestVersion;
    } catch (error) {
      this.logger.warn(`Failed to fetch latest version for ${packageName}`, error);
      return null;
    }
  }

  private async calculateFixedVersion(packageName: string, range: string): Promise<string | null> {
    const latestFromNpm = await this.getLatestVersionFromNpm(packageName);
    if (latestFromNpm) {
      return latestFromNpm;
    }

    const match = range.match(/[<>=]+\s*v?(\d+)\.(\d+)\.(\d+)(?:[-+.]?.*)?/);
    if (!match) {
      return null;
    }

    const major = parseInt(match[1], 10);
    const minor = parseInt(match[2], 10);
    const patch = parseInt(match[3], 10);

    return `${major}.${minor}.${patch + 1}`;
  }
}
