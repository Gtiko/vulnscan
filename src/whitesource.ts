/**
 * WhiteSource (Mend) API integration
 */

import axios, { AxiosInstance } from 'axios';
import { Vulnerability, WhiteSourceConfig, WhiteSourceVulnerabilityResponse } from './types';
import { Logger } from './logger';

export class WhiteSourceClient {
  private client: AxiosInstance;
  private logger: Logger;

  constructor(config: WhiteSourceConfig, logger: Logger) {
    this.client = axios.create({
      baseURL: config.baseUrl,
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${config.apiKey}`
      },
      timeout: 30000
    });

    this.logger = logger;
  }

  public async getVulnerabilities(projectToken?: string): Promise<Vulnerability[]> {
    const config = this.client.defaults.headers as any;
    const userKey = config.Authorization?.split(' ')[1]?.split(' ')[0];

    if (!userKey) {
      throw new Error('User key not found in configuration');
    }

    const payload = {
      userKey: userKey,
      requestType: 'getVulnerabilities',
      ...(projectToken && { projectToken })
    };

    try {
      this.logger.info('Fetching vulnerabilities from WhiteSource API');
      const response = await this.client.post<WhiteSourceVulnerabilityResponse>('/v1.3/vulnerabilities', payload);
      
      const vulnerabilities: Vulnerability[] = [];
      
      if (response.data.vulnerabilities) {
        for (const vulnData of response.data.vulnerabilities) {
          const vulnerability: Vulnerability = {
            name: vulnData.name || '',
            severity: vulnData.severity || '',
            description: vulnData.description || '',
            packageName: vulnData.name || '',
            currentVersion: vulnData.version || '',
            fixedVersion: vulnData.fixedVersion,
            cve: vulnData.cve
          };
          vulnerabilities.push(vulnerability);
        }
      }

      this.logger.info(`Found ${vulnerabilities.length} vulnerabilities`);
      return vulnerabilities;

    } catch (error) {
      if (axios.isAxiosError(error)) {
        this.logger.error(`WhiteSource API error: ${error.message}`, error.response?.data);
      } else {
        this.logger.error('Unexpected error calling WhiteSource API', error);
      }
      throw error;
    }
  }

  public async testConnection(): Promise<boolean> {
    try {
      await this.getVulnerabilities();
      return true;
    } catch (error) {
      this.logger.error('WhiteSource connection test failed', error);
      return false;
    }
  }
}
