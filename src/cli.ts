#!/usr/bin/env node

/**
 * Global CLI entry point for vulnscan
 * Can be installed globally and used from any directory
 */

import { Command } from 'commander';
import * as path from 'path';
import * as fs from 'fs';
import { VulnerabilityChecker } from './vulnerability-checker';
import { RepositoryScanner } from './repository-scanner';
import { Repository, RepositoryScanOptions } from './types';
import { Logger } from './logger';

const program = new Command();

program
  .name('vulnscan')
  .description('Interactive vulnerability scanner and Docker updater with automatic PR creation')
  .version('1.0.0');

// Scan current directory
program
  .command('scan')
  .description('Scan current directory for vulnerabilities and Docker updates')
  .option('-i, --interactive', 'Interactive mode with prompts for updates and PR creation')
  .option('-a, --auto-update', 'Automatically update Docker images and fix vulnerabilities')
  .option('-b, --backup', 'Create backups before updating')
  .option('-v, --verbose', 'Verbose output')
  .option('--docker-only', 'Only scan for Docker updates')
  .option('--npm-only', 'Only scan for npm vulnerabilities')
  .action(async (options) => {
    const checker = new VulnerabilityChecker('vulnscan.config.yaml');
    const logger = new Logger({ level: options.verbose ? 'debug' : 'info', file: '' });
    const scanner = new RepositoryScanner(checker, logger);

    try {
      const currentDir = process.cwd();
      console.log(`🔍 Scanning directory: ${currentDir}`);

      // Check if it's a git repository for PR creation
      const isGitRepo = fs.existsSync(path.join(currentDir, '.git'));
      if (!isGitRepo && options.interactive) {
        console.log('⚠️  Not a git repository. PR creation will not be available.');
      }

      // Create repository config for current directory
      const repository: Repository = {
        name: path.basename(currentDir),
        type: 'local',
        path: currentDir,
        url: currentDir
      };

      console.log('\n🚀 Starting vulnerability scan...');

      // Scan the repository using scanRepositories with single repository
      const results = await scanner.scanRepositories({
        repositories: [repository],
        autoUpdate: options.autoUpdate,
        backup: options.backup,
        interactive: options.interactive,
        maxConcurrent: 1
      });

      const result = results[0];

      // Display results
      console.log('\n📊 Scan Results:');
      console.log(`🐳 Docker images found: ${result.dockerImages.length}`);
      console.log(`🔒 Vulnerabilities found: ${result.vulnerabilities.length}`);

      if (result.dockerImages.length > 0) {
        console.log('\n🐳 Docker Images:');
        result.dockerImages.forEach((img: any) => {
          const status = img.needsUpdate ? '⚠️  UPDATE' : '✅ OK';
          console.log(`  ${status} ${img.name}:${img.currentTag} ${img.needsUpdate ? `→ ${img.latestTag}` : ''}`);
        });
      }

      if (result.vulnerabilities.length > 0) {
        console.log('\nVulnerabilities:');
        const highCount = result.vulnerabilities.filter((v: any) => v.severity === 'HIGH').length;
        const moderateCount = result.vulnerabilities.filter((v: any) => v.severity === 'MODERATE').length;
        const lowCount = result.vulnerabilities.filter((v: any) => v.severity === 'LOW').length;

        console.log(`  🔴 HIGH: ${highCount}`);
        console.log(`  🟡 MODERATE: ${moderateCount}`);
        console.log(`  🟢 LOW: ${lowCount}`);
      }

      if (result.errors && result.errors.length > 0) {
        console.log('\nErrors:');
        result.errors.forEach((error: string) => console.log(`  ${error}`));
      }

      if (result.vulnerabilities.length > 0) {
        console.log('\nVulnerabilities:');
        const highVulns = result.vulnerabilities.filter((v: any) => v.severity === 'HIGH');
        const moderateVulns = result.vulnerabilities.filter((v: any) => v.severity === 'MODERATE');
        const lowVulns = result.vulnerabilities.filter((v: any) => v.severity === 'LOW');

        console.log(`  🔴 HIGH: ${highVulns.length}`);
        highVulns.forEach((v: any) => {
          const versionInfo = v.fixedVersion ? `${v.currentVersion} → ${v.fixedVersion}` : `${v.currentVersion}`;
          console.log(`     • ${v.packageName}: ${versionInfo}`);
        });

        console.log(`  🟡 MODERATE: ${moderateVulns.length}`);
        moderateVulns.forEach((v: any) => {
          const versionInfo = v.fixedVersion ? `${v.currentVersion} → ${v.fixedVersion}` : `${v.currentVersion}`;
          console.log(`     • ${v.packageName}: ${versionInfo}`);
        });

        console.log(`  🟢 LOW: ${lowVulns.length}`);
        lowVulns.forEach((v: any) => {
          const versionInfo = v.fixedVersion ? `${v.currentVersion} → ${v.fixedVersion}` : `${v.currentVersion}`;
          console.log(`     • ${v.packageName}: ${versionInfo}`);
        });
      }

      if (result.vulnerabilities.length === 0 && result.dockerImages.length === 0) {
        console.log('\nNo vulnerabilities or Docker updates found. Everything looks good!');
      }

      process.exit(0); // Ensure CLI exits properly

    } catch (error: any) {
      console.error('Scan failed:', error);
      process.exit(1);
    }
  });

// Quick scan command (alias for scan)
program
  .command('quick')
  .description('Quick scan of current directory (no interactive prompts)')
  .option('-v, --verbose', 'Verbose output')
  .action(async (options) => {
    const checker = new VulnerabilityChecker('vulnscan.config.yaml');
    const logger = new Logger({ level: options.verbose ? 'debug' : 'info', file: '' });
    const scanner = new RepositoryScanner(checker, logger);

    try {
      const currentDir = process.cwd();
      console.log(`🔍 Quick scanning: ${currentDir}`);

      const repository: Repository = {
        name: path.basename(currentDir),
        type: 'local',
        path: currentDir,
        url: currentDir
      };

      const results = await scanner.scanRepositories({
        repositories: [repository],
        autoUpdate: false,
        backup: false,
        interactive: false,
        maxConcurrent: 1
      });

      const result = results[0];
      console.log(`\n📊 Scan Results for ${result.repository.name}:`);

      // Show Docker images
      if (result.dockerImages.length > 0) {
        console.log('\n🐳 Docker Images:');
        result.dockerImages.forEach((img: any) => {
          const status = img.needsUpdate ? '⚠️  UPDATE' : '✅ OK';
          console.log(`  ${status} ${img.name}:${img.currentTag} ${img.needsUpdate ? `→ ${img.latestTag}` : ''}`);
        });
      }

      // Show vulnerabilities by severity
      if (result.vulnerabilities.length > 0) {
        console.log('\n🔒 Vulnerabilities:');
        const highVulns = result.vulnerabilities.filter((v: any) => v.severity === 'HIGH');
        const moderateVulns = result.vulnerabilities.filter((v: any) => v.severity === 'MODERATE');
        const lowVulns = result.vulnerabilities.filter((v: any) => v.severity === 'LOW');

        console.log(`  🔴 HIGH: ${highVulns.length}`);
        highVulns.forEach((v: any) => {
          const versionInfo = v.fixedVersion ? `${v.currentVersion} → ${v.fixedVersion}` : `${v.currentVersion}`;
          console.log(`     • ${v.packageName}: ${versionInfo}`);
        });

        console.log(`  🟡 MODERATE: ${moderateVulns.length}`);
        moderateVulns.forEach((v: any) => {
          const versionInfo = v.fixedVersion ? `${v.currentVersion} → ${v.fixedVersion}` : `${v.currentVersion}`;
          console.log(`     • ${v.packageName}: ${versionInfo}`);
        });

        console.log(`  🟢 LOW: ${lowVulns.length}`);
        lowVulns.forEach((v: any) => {
          const versionInfo = v.fixedVersion ? `${v.currentVersion} → ${v.fixedVersion}` : `${v.currentVersion}`;
          console.log(`     • ${v.packageName}: ${versionInfo}`);
        });
      }

      if (result.vulnerabilities.length === 0 && result.dockerImages.length === 0) {
        console.log('\n✅ No vulnerabilities or Docker updates found. Everything looks good!');
      }

      process.exit(0); // Ensure CLI exits properly

    } catch (error: any) {
      console.error('❌ Quick scan failed:', error);
      process.exit(1);
    }
  });

// Scan specific file
program
  .command('dockerfile <path>')
  .description('Scan specific Dockerfile for updates')
  .option('-v, --verbose', 'Verbose output')
  .action(async (dockerfilePath: string, options: any) => {
    const checker = new VulnerabilityChecker('vulnscan.config.yaml');
    const logger = new Logger({ level: options.verbose ? 'debug' : 'info', file: '' });
    const scanner = new RepositoryScanner(checker, logger);

    try {
      const fullPath = path.resolve(dockerfilePath);
      console.log(`🔍 Scanning Dockerfile: ${fullPath}`);

      if (!fs.existsSync(fullPath)) {
        console.error('❌ Dockerfile not found:', fullPath);
        process.exit(1);
      }

      const dockerImages = await checker.checkDockerUpdates(fullPath);

      console.log('\n📊 Docker Image Updates:');
      dockerImages.forEach((img: any) => {
        const status = img.needsUpdate ? '⚠️  UPDATE' : '✅ OK';
        console.log(`  ${status} ${img.name}:${img.currentTag} ${img.needsUpdate ? `→ ${img.latestTag}` : ''}`);
      });

    } catch (error: any) {
      console.error('❌ Dockerfile scan failed:', error);
      process.exit(1);
    }
  });

// Init command to create config file
program
  .command('init')
  .description('Create default configuration file in current directory')
  .action(() => {
    const defaultConfig = {
      whitesource: {
        apiKey: "your-api-key-here",
        userKey: "your-user-key-here",
        baseUrl: "https://saas.whitesourcesoftware.com/api"
      },
      docker: {
        autoUpdate: false,
        backup: true
      },
      logging: {
        level: 'INFO',
        file: ''
      },
      npm: {
        autoFix: false,
        force: false
      },
      git: {
        autoCreatePR: false
      }
    };

    const configPath = path.join(process.cwd(), 'vulnscan.config.yaml');

    if (fs.existsSync(configPath)) {
      console.log('⚠️  Configuration file already exists:', configPath);
      return;
    }

    fs.writeFileSync(configPath, require('yaml').stringify(defaultConfig));
    console.log('✅ Configuration file created:', configPath);
    console.log('📝 Edit the file to add your API keys and preferences');
  });

// Parse command line arguments
program.parse();
