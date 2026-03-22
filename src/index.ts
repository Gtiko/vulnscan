#!/usr/bin/env node

/**
 * CLI entry point for the vulnerability checker
 */

import { Command } from 'commander';
import { VulnerabilityChecker } from './vulnerability-checker';
import { Repository } from './types';

const program = new Command();

program
  .name('vulnerability-checker')
  .description('Check vulnerabilities and update Docker images with WhiteSource (Mend) integration')
  .version('1.0.0');

program
  .command('scan')
  .description('Run vulnerability and Docker scan')
  .option('-c, --config <file>', 'Configuration file path', 'config.yaml')
  .option('-d, --dockerfile <path>', 'Dockerfile path', 'Dockerfile')
  .option('-p, --project-token <token>', 'WhiteSource project token')
  .option('-a, --auto-update', 'Automatically update Docker images', false)
  .option('--no-backup', 'Skip backup when updating images', false)
  .action(async (options) => {
    try {
      const checker = new VulnerabilityChecker(options.config);
      const report = await checker.runScan({
        dockerfilePath: options.dockerfile,
        projectToken: options.projectToken,
        autoUpdate: options.autoUpdate,
        backup: options.backup
      });

      console.log('\n' + '='.repeat(50));
      console.log('SCAN COMPLETE');
      console.log('='.repeat(50));
      console.log(report);

    } catch (error) {
      console.error(`Error: ${error}`);
      process.exit(1);
    }
  });

program
  .command('test')
  .description('Test API connections')
  .option('-c, --config <file>', 'Configuration file path', 'config.yaml')
  .action(async (options) => {
    try {
      const checker = new VulnerabilityChecker(options.config);
      const connections = await checker.testConnections();

      console.log('Connection Test Results:');
      console.log(`WhiteSource: ${connections.whitesource ? '✓ Connected' : '✗ Failed'}`);
      console.log(`Docker: ${connections.docker ? '✓ Connected' : '✗ Failed'}`);

      if (!connections.whitesource || !connections.docker) {
        process.exit(1);
      }

    } catch (error) {
      console.error(`Error: ${error}`);
      process.exit(1);
    }
  });

program
  .command('check-vulnerabilities')
  .description('Check for vulnerabilities only')
  .option('-c, --config <file>', 'Configuration file path', 'config.yaml')
  .option('-p, --project-token <token>', 'WhiteSource project token')
  .action(async (options) => {
    try {
      const checker = new VulnerabilityChecker(options.config);
      const vulnerabilities = await checker.checkVulnerabilities(options.projectToken);

      console.log(`Found ${vulnerabilities.length} vulnerabilities:`);
      for (const vuln of vulnerabilities) {
        console.log(`- ${vuln.name} (${vuln.severity}) - ${vuln.packageName} v${vuln.currentVersion}`);
      }

    } catch (error) {
      console.error(`Error: ${error}`);
      process.exit(1);
    }
  });

program
  .command('check-docker')
  .description('Check Docker image updates only')
  .option('-c, --config <file>', 'Configuration file path', 'config.yaml')
  .option('-d, --dockerfile <path>', 'Dockerfile path', 'Dockerfile')
  .action(async (options) => {
    try {
      const checker = new VulnerabilityChecker(options.config);
      const dockerImages = await checker.checkDockerUpdates(options.dockerfile);

      console.log(`Docker Image Updates:`);
      for (const img of dockerImages) {
        if (img.needsUpdate) {
          console.log(`- ${img.name}: ${img.currentTag} -> ${img.latestTag} (UPDATE AVAILABLE)`);
        } else {
          console.log(`- ${img.name}: ${img.currentTag} (up to date)`);
        }
      }

    } catch (error) {
      console.error(`Error: ${error}`);
      process.exit(1);
    }
  });

program
  .command('scan-repositories')
  .description('Scan multiple repositories for vulnerabilities and Docker updates')
  .option('--repos <file>', 'JSON file containing repository list', 'repositories.json')
  .option('--max-concurrent <number>', 'Maximum concurrent scans', '3')
  .option('--auto-update', 'Automatically update Docker images')
  .option('--no-backup', 'Skip creating backups before updating')
  .option('--interactive', 'Interactive mode for updates and PR creation')
  .action(async (options) => {
    try {
      const checker = new VulnerabilityChecker(options.config);
      await checker.scanRepositories({
        repositoriesFile: options.repos,
        maxConcurrent: parseInt(options.maxConcurrent),
        autoUpdate: options.autoUpdate,
        backup: options.backup !== false,
        interactive: options.interactive
      });
    } catch (error) {
      console.error(`Error: ${error}`);
      process.exit(1);
    }
  });

program.parse(process.argv);
