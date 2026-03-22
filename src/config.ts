/**
 * Configuration management for the vulnerability checker
 */

import * as fs from 'fs';
import * as path from 'path';
import * as yaml from 'yaml';
import { Config, WhiteSourceConfig, DockerConfig, LoggingConfig } from './types';

export class ConfigManager {
  private config: Config;

  constructor(configFile: string = 'config.yaml') {
    this.config = this.loadConfig(configFile);
  }

  private loadConfig(configFile: string): Config {
    try {
      const configPath = path.resolve(configFile);
      if (!fs.existsSync(configPath)) {
        console.warn(`Config file ${configFile} not found, using defaults`);
        return this.getDefaultConfig();
      }

      const fileContent = fs.readFileSync(configPath, 'utf8');
      const config = yaml.parse(fileContent) as Config;

      // Validate required fields
      this.validateConfig(config);

      return config;
    } catch (error) {
      console.error(`Error loading config file: ${error}`);
      throw error;
    }
  }

  private validateConfig(config: Config): void {
    if (!config.whitesource) {
      throw new Error('Missing whitesource configuration');
    }

    if (!config.whitesource.apiKey || !config.whitesource.userKey) {
      throw new Error('WhiteSource API key and user key must be configured');
    }
  }

  private getDefaultConfig(): Config {
    return {
      whitesource: {
        apiKey: '',
        userKey: '',
        baseUrl: 'https://saas.whitesourcesoftware.com/api'
      },
      docker: {
        registry: 'docker.io',
        autoUpdate: false,
        backupImages: true
      },
      logging: {
        level: 'INFO',
        file: ''
      }
    };
  }

  public getConfig(): Config {
    return this.config;
  }

  public getWhiteSourceConfig(): WhiteSourceConfig {
    return this.config.whitesource;
  }

  public getDockerConfig(): DockerConfig {
    return this.config.docker;
  }

  public getLoggingConfig(): LoggingConfig {
    return this.config.logging;
  }

  public updateConfig(updates: Partial<Config>): void {
    this.config = { ...this.config, ...updates };
  }
}
