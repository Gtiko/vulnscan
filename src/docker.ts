/**
 * Docker integration for image management
 */

import Docker from 'dockerode';
import * as fs from 'fs';
import * as path from 'path';
import axios from 'axios';
import { DockerImage, DockerConfig, DockerTagResponse } from './types';
import { Logger } from './logger';

export class DockerManager {
  private docker: Docker;
  private logger: Logger;
  private config: DockerConfig;

  constructor(config: DockerConfig, logger: Logger) {
    this.docker = new Docker();
    this.logger = logger;
    this.config = config;
  }

  public async testConnection(): Promise<boolean> {
    try {
      await this.docker.ping();
      this.logger.info('Docker connection successful');
      return true;
    } catch (error) {
      this.logger.error('Docker connection failed', error);
      return false;
    }
  }

  public getImagesFromDockerfile(dockerfilePath: string = 'Dockerfile'): string[] {
    const images: string[] = [];

    try {
      const fullPath = path.resolve(dockerfilePath);
      if (!fs.existsSync(fullPath)) {
        this.logger.warn(`Dockerfile ${dockerfilePath} not found`);
        return images;
      }

      const content = fs.readFileSync(fullPath, 'utf8');
      const fromPattern = /^FROM\s+([^\s]+)/gm;
      const matches = content.match(fromPattern);

      if (matches) {
        for (const match of matches) {
          const image = match.replace(/^FROM\s+/, '');
          if (image.includes(':')) {
            images.push(image);
          } else {
            images.push(`${image}:latest`);
          }
        }
      }

    } catch (error) {
      this.logger.error(`Error reading Dockerfile: ${dockerfilePath}`, error);
    }

    return images;
  }

  public async checkImageUpdates(images: string[]): Promise<DockerImage[]> {
    const dockerImages: DockerImage[] = [];

    for (const image of images) {
      try {
        const dockerImage = await this.checkSingleImage(image);
        dockerImages.push(dockerImage);

        if (dockerImage.needsUpdate) {
          this.logger.info(`Update available: ${dockerImage.name}:${dockerImage.currentTag} -> ${dockerImage.name}:${dockerImage.latestTag}`);
        } else {
          this.logger.info(`Image ${dockerImage.name}:${dockerImage.currentTag} is up to date`);
        }

      } catch (error) {
        this.logger.error(`Error checking image ${image}`, error);
      }
    }

    return dockerImages;
  }

  private async checkSingleImage(image: string): Promise<DockerImage> {
    let name: string;
    let currentTag: string;

    if (image.includes(':')) {
      const parts = image.split(':');
      currentTag = parts.pop() || 'latest';
      name = parts.join(':');
    } else {
      name = image;
      currentTag = 'latest';
    }

    const latestTag = await this.getLatestImageTag(name);
    const needsUpdate = currentTag !== latestTag;

    return {
      name,
      currentTag,
      latestTag,
      needsUpdate
    };
  }

  private async getLatestImageTag(imageName: string): Promise<string> {
    try {
      // Try Docker Hub API first
      const registryUrl = `https://registry.hub.docker.com/v2/repositories/${imageName}/tags/`;
      const response = await axios.get<DockerTagResponse>(registryUrl);

      if (response.status === 200 && response.data.results?.length > 0) {
        // For Node.js, find the latest stable version (not latest, not rc, not beta)
        if (imageName.includes('node')) {
          const stableTags = response.data.results
            .map(tag => tag.name)
            .filter(tag => {
              // Match stable version numbers like "18", "19", "20", "18.17.0", etc.
              return /^\d+(\.\d+)*$/.test(tag) &&
                !tag.includes('rc') &&
                !tag.includes('beta') &&
                !tag.includes('alpha') &&
                !tag.includes('test');
            })
            .sort((a, b) => {
              // Sort by version number (descending)
              const aParts = a.split('.').map(Number);
              const bParts = b.split('.').map(Number);

              for (let i = 0; i < Math.max(aParts.length, bParts.length); i++) {
                const aPart = aParts[i] || 0;
                const bPart = bParts[i] || 0;
                if (aPart !== bPart) {
                  return bPart - aPart; // descending
                }
              }
              return 0;
            });

          if (stableTags.length > 0) {
            // Return the highest stable version (e.g., "20" or "19.9.0")
            const latestStable = stableTags[0];
            // If it's a major version like "20", return it as-is
            // If it's a full version like "20.12.2", extract the major version
            const majorVersion = latestStable.split('.')[0];
            return majorVersion;
          }
        }

        // For other images, try to find a stable version or fall back to latest
        const stableTags = response.data.results
          .map(tag => tag.name)
          .filter(tag => tag !== 'latest' && !tag.includes('rc') && !tag.includes('beta'))
          .sort((a, b) => {
            // Simple numeric sort for version-like tags
            const aNum = parseFloat(a.replace(/[^\d.]/g, ''));
            const bNum = parseFloat(b.replace(/[^\d.]/g, ''));
            return bNum - aNum;
          });

        return stableTags[0] || response.data.results[0].name;
      }

      // Fallback to known stable versions for common images
      return this.getKnownStableVersion(imageName);

    } catch (error) {
      this.logger.warn(`Could not fetch latest tag for ${imageName}, using fallback`, error);
      return this.getKnownStableVersion(imageName);
    }
  }

  private getKnownStableVersion(imageName: string): string {
    // Fallback known stable versions for common images
    const knownVersions: { [key: string]: string } = {
      'node': '20',  // Current LTS
      'nginx': '1.25',
      'redis': '7',
      'python': '3.11',
      'ubuntu': '22.04',
      'alpine': '3.19'
    };

    // Extract base name (e.g., 'node' from 'node:18-alpine')
    const baseName = imageName.split(':')[0];

    return knownVersions[baseName] || 'latest';
  }

  public async updateImage(dockerImage: DockerImage, backup: boolean = true): Promise<boolean> {
    if (!dockerImage.needsUpdate) {
      this.logger.info(`No update needed for ${dockerImage.name}:${dockerImage.currentTag}`);
      return true;
    }

    try {
      const currentImage = `${dockerImage.name}:${dockerImage.currentTag}`;
      const newImage = `${dockerImage.name}:${dockerImage.latestTag}`;

      // Backup current image if requested
      if (backup) {
        const backupName = `${dockerImage.name}:${dockerImage.currentTag}_backup_${new Date().toISOString().replace(/[:.]/g, '-')}`;
        const currentImageObj = await this.docker.getImage(currentImage);
        await currentImageObj.tag({ repo: dockerImage.name, tag: `${dockerImage.currentTag}_backup_${Date.now()}` });
        this.logger.info(`Created backup: ${backupName}`);
      }

      // Pull new image
      this.logger.info(`Pulling new image: ${newImage}`);
      await this.docker.pull(dockerImage.name, { tag: dockerImage.latestTag });

      this.logger.info(`Successfully updated ${currentImage} to ${newImage}`);
      return true;

    } catch (error) {
      this.logger.error(`Failed to update ${dockerImage.name}`, error);
      return false;
    }
  }

  public updateDockerfile(dockerfilePath: string = 'Dockerfile', dockerImages: DockerImage[]): void {
    if (!dockerImages || dockerImages.length === 0) {
      return;
    }

    try {
      const fullPath = path.resolve(dockerfilePath);
      let content = fs.readFileSync(fullPath, 'utf8');

      // Update FROM lines
      for (const dockerImage of dockerImages) {
        if (dockerImage.needsUpdate) {
          const oldFrom = `FROM ${dockerImage.name}:${dockerImage.currentTag}`;
          const newFrom = `FROM ${dockerImage.name}:${dockerImage.latestTag}`;
          content = content.replace(oldFrom, newFrom);
        }
      }

      fs.writeFileSync(fullPath, content, 'utf8');
      this.logger.info(`Updated ${dockerfilePath} with new image versions`);

    } catch (error) {
      this.logger.error(`Error updating Dockerfile: ${dockerfilePath}`, error);
    }
  }
}
