/**
 * Interactive prompts for vulnerability updates and PR creation
 */

import * as readline from 'readline';
import { Vulnerability, DockerImage } from './types';
import { Logger } from './logger';

export interface InteractiveChoices {
  updateDockerImages: boolean;
  updateNpmPackages: boolean;
  createPullRequest: boolean;
  backup?: boolean;
  force?: boolean;
  branchName?: string;
  prTitle?: string;
  prDescription?: string;
}

export class InteractiveHandler {
  private rl: readline.Interface;
  private logger: Logger;

  constructor(logger: Logger) {
    this.logger = logger;
    this.rl = readline.createInterface({
      input: process.stdin,
      output: process.stdout,
      crlfDelay: Infinity
    });
  }

  public async promptForUpdates(
    vulnerabilities: Vulnerability[],
    dockerImages: DockerImage[]
  ): Promise<InteractiveChoices> {
    console.log('\n' + '='.repeat(60));
    console.log('INTERACTIVE UPDATE MODE');
    console.log('='.repeat(60));

    const choices: InteractiveChoices = {
      updateDockerImages: false,
      updateNpmPackages: false,
      createPullRequest: false
    };

    // Show summary
    console.log(`\nFound ${vulnerabilities.length} vulnerabilities and ${dockerImages.length} Docker image updates:`);

    if (dockerImages.length > 0) {
      console.log('\n🐳 Docker Images to Update:');
      dockerImages.forEach(img => {
        console.log(`  - ${img.name}: ${img.currentTag} → ${img.latestTag}`);
      });
    }

    if (vulnerabilities.length > 0) {
      console.log('\n🔒 Vulnerabilities to Fix:');
      const highVulns = vulnerabilities.filter(v => v.severity === 'HIGH');
      const moderateVulns = vulnerabilities.filter(v => v.severity === 'MODERATE');
      const lowVulns = vulnerabilities.filter(v => v.severity === 'LOW');

      console.log(`  🔴 HIGH: ${highVulns.length}`);
      highVulns.forEach(v => {
        const versionInfo = v.fixedVersion ? `${v.currentVersion} → ${v.fixedVersion}` : `${v.currentVersion}`;
        console.log(`     • ${v.packageName}: ${versionInfo}`);
      });

      console.log(`  🟡 MODERATE: ${moderateVulns.length}`);
      moderateVulns.forEach(v => {
        const versionInfo = v.fixedVersion ? `${v.currentVersion} → ${v.fixedVersion}` : `${v.currentVersion}`;
        console.log(`     • ${v.packageName}: ${versionInfo}`);
      });

      console.log(`  🟢 LOW: ${lowVulns.length}`);
      lowVulns.forEach(v => {
        const versionInfo = v.fixedVersion ? `${v.currentVersion} → ${v.fixedVersion}` : `${v.currentVersion}`;
        console.log(`     • ${v.packageName}: ${versionInfo}`);
      });
    }

    // Prompt for Docker updates
    if (dockerImages.length > 0) {
      choices.updateDockerImages = await this.askYesNo('\nUpdate Docker images? (y/n): ');
      if (choices.updateDockerImages) {
        choices.backup = await this.askYesNo('Create backup before updating? (y/n): ');
      }
    }

    // Prompt for npm updates
    if (vulnerabilities.length > 0) {
      choices.updateNpmPackages = await this.askYesNo('\nUpdate npm packages to fix vulnerabilities? (y/n): ');
      if (choices.updateNpmPackages && !choices.backup) {
        choices.backup = await this.askYesNo('Create backup before updating? (y/n): ');
      }
      if (choices.updateNpmPackages) {
        choices.force = await this.askYesNo('Use --force for npm audit fix (may include breaking changes)? (y/n): ');
      }
    }

    // Prompt for PR creation
    if (choices.updateDockerImages || choices.updateNpmPackages) {
      choices.createPullRequest = await this.askYesNo('\nCreate pull request with changes? (y/n): ');

      if (choices.createPullRequest) {
        choices.branchName = await this.askQuestion('Enter branch name: ', 'security-updates-' + Date.now());
        choices.prTitle = await this.askQuestion('Enter PR title: ', 'Security Updates: Fix vulnerabilities and update dependencies');
        choices.prDescription = await this.askQuestion('Enter PR description: ', 'This PR addresses security vulnerabilities and updates outdated dependencies.');
      }
    }

    console.log('\n' + '='.repeat(60));
    console.log('CHOICES SUMMARY:');
    console.log(`- Update Docker Images: ${choices.updateDockerImages ? 'YES' : 'NO'}`);
    console.log(`- Update npm Packages: ${choices.updateNpmPackages ? 'YES' : 'NO'}`);
    console.log(`- Create Pull Request: ${choices.createPullRequest ? 'YES' : 'NO'}`);
    if (choices.createPullRequest) {
      console.log(`- Branch: ${choices.branchName}`);
      console.log(`- PR Title: ${choices.prTitle}`);
    }
    console.log('='.repeat(60));

    const confirm = await this.askYesNo('\nProceed with these choices? (y/n): ');
    if (!confirm) {
      throw new Error('User cancelled the operation');
    }

    return choices;
  }

  private async askYesNo(question: string): Promise<boolean> {
    return new Promise((resolve) => {
      this.rl.question(question, (answer) => {
        resolve(answer.toLowerCase().trim() === 'y' || answer.toLowerCase().trim() === 'yes');
      });
    });
  }

  private async askQuestion(question: string, defaultValue?: string): Promise<string> {
    return new Promise((resolve) => {
      const prompt = defaultValue ? `${question} (${defaultValue}): ` : question;
      this.rl.question(prompt, (answer) => {
        resolve(answer.trim() || defaultValue || '');
      });
    });
  }

  public close(): void {
    this.rl.close();
  }
}
