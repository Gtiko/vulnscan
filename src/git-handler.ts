/**
 * Git operations for creating pull requests
 */

import { exec } from 'child_process';
import { promisify } from 'util';
import * as fs from 'fs';
import * as path from 'path';
import { Logger } from './logger';

const execAsync = promisify(exec);

export interface GitPRConfig {
  branchName: string;
  prTitle: string;
  prDescription: string;
}

export class GitHandler {
  private logger: Logger;
  private repoPath: string;

  constructor(logger: Logger) {
    this.logger = logger;
    this.repoPath = '';
  }

  public async createPullRequest(repoPath: string, config: GitPRConfig): Promise<boolean> {
    try {
      this.logger.info(`Creating pull request in ${repoPath}`);
      this.repoPath = repoPath; // Set repoPath for use in other methods

      // Check if we're in a git repository
      await this.checkGitRepository(repoPath);

      // Create and checkout new branch
      await this.createAndCheckoutBranch(repoPath, config.branchName);

      // Stage and commit changes
      await this.commitChanges(repoPath, config.prTitle);

      // Push branch to remote
      await this.pushBranch(repoPath, config.branchName);

      // Create pull request (if GitHub CLI is available)
      const prUrl = await this.createGitHubPR(config);

      if (prUrl) {
        this.logger.info(`Pull request created: ${prUrl}`);
        console.log(`\n🎉 Pull request created successfully!`);
        console.log(`📎 PR URL: ${prUrl}`);
      } else {
        this.logger.info('Branch pushed. Please create PR manually.');
        console.log(`\n📋 Branch "${config.branchName}" pushed to remote.`);
        console.log(`💡 Please create a pull request manually.`);
      }

      return true;

    } catch (error) {
      this.logger.error('Failed to create pull request', error);
      console.error(`❌ Failed to create pull request: ${error}`);
      return false;
    }
  }

  private async checkGitRepository(repoPath: string): Promise<void> {
    try {
      await execAsync('git rev-parse --git-dir', { cwd: repoPath });
    } catch (error) {
      throw new Error('Not a git repository');
    }
  }

  private async createAndCheckoutBranch(repoPath: string, branchName: string): Promise<void> {
    try {
      // Get current branch
      const currentBranch = await this.getCurrentBranch(repoPath);

      // If we're already on the target branch, that's fine
      if (currentBranch === branchName) {
        this.logger.info(`Already on branch: ${branchName}`);
        return;
      }

      // Check if branch exists locally
      try {
        await execAsync(`git rev-parse --verify ${branchName}`, { cwd: repoPath });

        // Branch exists locally, checkout it
        await execAsync(`git checkout ${branchName}`, { cwd: repoPath });
        this.logger.info(`Checked out existing branch: ${branchName}`);

        // Pull latest changes from remote
        try {
          await execAsync(`git pull origin ${branchName}`, { cwd: repoPath });
          this.logger.info(`Pulled latest changes for branch: ${branchName}`);
        } catch (pullError) {
          this.logger.warn(`Could not pull latest changes for ${branchName}`, pullError);
        }

      } catch {
        // Branch doesn't exist locally, create it
        await execAsync(`git checkout -b ${branchName}`, { cwd: repoPath });
        this.logger.info(`Created new branch: ${branchName}`);
      }
    } catch (error) {
      throw new Error(`Failed to create/checkout branch: ${error}`);
    }
  }

  private async commitChanges(repoPath: string, message: string): Promise<void> {
    try {
      // Stage all changes
      await execAsync('git add .', { cwd: repoPath });

      // Check if there are changes to commit
      const { stdout: status } = await execAsync('git status --porcelain', { cwd: repoPath });

      if (!status.trim()) {
        this.logger.info('No changes to commit');
        return;
      }

      // Commit changes
      await execAsync(`git commit -m "${message}"`, { cwd: repoPath });
      this.logger.info('Changes committed successfully');

    } catch (error) {
      throw new Error(`Failed to commit changes: ${error}`);
    }
  }

  private async pushBranch(repoPath: string, branchName: string): Promise<void> {
    try {
      await execAsync(`git push -u origin ${branchName}`, { cwd: repoPath });
      this.logger.info(`Branch ${branchName} pushed to remote`);
    } catch (error) {
      throw new Error(`Failed to push branch: ${error}`);
    }
  }

  private async createGitHubPR(config: GitPRConfig): Promise<string | null> {
    try {
      // Try to use GitHub CLI if available
      this.logger.info('Attempting to create PR using GitHub CLI...');
      const { stdout } = await execAsync(`gh pr create --title "${config.prTitle}" --body "${config.prDescription}" --head ${config.branchName}`, {
        cwd: this.repoPath,
        timeout: 30000
      });
      this.logger.info('GitHub PR created via CLI');

      // Extract PR URL from output
      const match = stdout.match(/https:\/\/github\.com\/[^\/]+\/[^\/]+\/pull\/\d+/);
      if (match) {
        return match[0];
      }

      // If CLI didn't return URL, try to get it
      return await this.getLatestPRUrl();

    } catch (cliError) {
      this.logger.warn('GitHub CLI not available or failed, trying API method...', cliError);

      // Fallback to GitHub API
      try {
        return await this.createGitHubPRViaAPI(config);
      } catch (apiError) {
        this.logger.error('Both CLI and API methods failed', apiError);
        return null;
      }
    }
  }

  private async getLatestPRUrl(): Promise<string | null> {
    try {
      const { stdout } = await execAsync('gh pr list --limit 1 --json url', {
        cwd: this.repoPath,
        timeout: 10000
      });

      const prs = JSON.parse(stdout);
      if (prs && prs.length > 0) {
        return prs[0].url;
      }
    } catch (error) {
      this.logger.warn('Could not fetch latest PR URL', error);
    }

    return null;
  }

  private async createGitHubPRViaAPI(config: GitPRConfig): Promise<string | null> {
    try {
      // Get repository info from git remote
      const { stdout: remoteOutput } = await execAsync('git remote get-url origin', {
        cwd: this.repoPath,
        timeout: 10000
      });

      // Extract owner and repo from remote URL
      const remoteUrl = remoteOutput.trim();
      const match = remoteUrl.match(/github\.com[\/:]([^\/]+)\/(.+?)(\.git)?$/);

      if (!match) {
        throw new Error('Could not parse GitHub repository URL');
      }

      const [, owner, repo] = match;
      const repoName = repo.replace('.git', '');

      // Get default branch
      const { stdout: branchOutput } = await execAsync('git rev-parse --abbrev-ref origin/HEAD', {
        cwd: this.repoPath,
        timeout: 10000
      });
      const defaultBranch = branchOutput.replace('origin/', '').trim();

      // Check if GitHub token is available
      const githubToken = process.env.GITHUB_TOKEN || process.env.GH_TOKEN;

      if (!githubToken) {
        throw new Error('GitHub token not found. Please set GITHUB_TOKEN or GH_TOKEN environment variable, or install GitHub CLI (gh).');
      }

      // Create PR via GitHub API
      const prData = {
        title: config.prTitle,
        body: config.prDescription,
        head: config.branchName,
        base: defaultBranch
      };

      const response = await execAsync(`curl -X POST \
        -H "Authorization: token ${githubToken}" \
        -H "Accept: application/vnd.github.v3+json" \
        https://api.github.com/repos/${owner}/${repoName}/pulls \
        -d '${JSON.stringify(prData)}'`, {
        timeout: 30000
      });

      const prResponse = JSON.parse(response.stdout);

      if (prResponse.html_url) {
        this.logger.info('GitHub PR created via API');
        return prResponse.html_url;
      }

      throw new Error('PR creation response did not contain URL');

    } catch (error) {
      this.logger.error('GitHub API PR creation failed', error);
      throw error;
    }
  }

  public async hasUncommittedChanges(repoPath: string): Promise<boolean> {
    try {
      const { stdout } = await execAsync('git status --porcelain', { cwd: repoPath });
      return stdout.trim().length > 0;
    } catch (error) {
      return false;
    }
  }

  public async getCurrentBranch(repoPath: string): Promise<string> {
    try {
      const { stdout } = await execAsync('git rev-parse --abbrev-ref HEAD', { cwd: repoPath });
      return stdout.trim();
    } catch (error) {
      return 'main';
    }
  }
}
