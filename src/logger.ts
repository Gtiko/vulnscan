/**
 * Logging configuration using Winston
 */

import * as winston from 'winston';
import { LoggingConfig } from './types';

export class Logger {
  private logger: winston.Logger;

  constructor(config: LoggingConfig) {
    const transports: winston.transport[] = [
      new winston.transports.Console()
    ];

    // Only add file transport if file path is provided
    if (config.file && config.file.trim() !== '') {
      transports.push(new winston.transports.File({ filename: config.file }));
    }

    this.logger = winston.createLogger({
      level: config.level.toLowerCase(),
      format: winston.format.combine(
        winston.format.timestamp(),
        winston.format.errors({ stack: true }),
        winston.format.printf(({ timestamp, level, message, stack }) => {
          return `${timestamp} - vulnerability_checker - ${level.toUpperCase()} - ${stack || message}`;
        })
      ),
      transports: transports
    });
  }

  public info(message: string, meta?: any): void {
    this.logger.info(message, meta);
  }

  public warn(message: string, meta?: any): void {
    this.logger.warn(message, meta);
  }

  public error(message: string, error?: Error | any): void {
    this.logger.error(message, error);
  }

  public debug(message: string, meta?: any): void {
    this.logger.debug(message, meta);
  }
}
