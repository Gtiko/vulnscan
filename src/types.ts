/**
 * Type definitions for the vulnerability checker
 */

export interface Vulnerability {
  name: string;
  severity: string;
  description: string;
  packageName: string;
  currentVersion: string;
  fixedVersion?: string;
  cve?: string;
}

export interface DockerImage {
  name: string;
  currentTag: string;
  latestTag: string;
  needsUpdate: boolean;
}

export interface Repository {
  name: string;
  url: string;
  type: 'github' | 'gitlab' | 'bitbucket' | 'local';
  path?: string;
  branch?: string;
}

export interface RepositoryScanResult {
  repository: Repository;
  vulnerabilities: Vulnerability[];
  dockerImages: DockerImage[];
  scanTime: Date;
  errors?: string[];
}

export interface WhiteSourceConfig {
  apiKey: string;
  userKey: string;
  baseUrl: string;
}

export interface DockerConfig {
  registry: string;
  autoUpdate: boolean;
  backupImages: boolean;
}

export interface LoggingConfig {
  level: string;
  file: string;
}

export interface Config {
  whitesource: WhiteSourceConfig;
  docker: DockerConfig;
  logging: LoggingConfig;
  repositories?: {
    defaultBranch: string;
    maxConcurrentScans: number;
  };
}

export interface WhiteSourceVulnerabilityResponse {
  vulnerabilities: Array<{
    name: string;
    severity: string;
    description: string;
    version: string;
    fixedVersion?: string;
    cve?: string;
  }>;
}

export interface DockerTagResponse {
  results: Array<{
    name: string;
  }>;
}

export interface ScanOptions {
  dockerfilePath?: string;
  projectToken?: string;
  autoUpdate?: boolean;
  backup?: boolean;
}

export interface RepositoryScanOptions {
  repositoriesFile?: string;
  repositories?: Repository[];
  projectToken?: string;
  autoUpdate?: boolean;
  backup?: boolean;
  interactive?: boolean;
  maxConcurrent?: number;
}
