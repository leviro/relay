/**
 * Logger Module
 *
 * Centralized logging using Pino
 */

import pino from 'pino';
import { config } from './config.js';

// Create logger instance
export const logger = pino({
  level: config.logLevel,
  transport: config.isDev
    ? {
        target: 'pino-pretty',
        options: {
          colorize: true,
          translateTime: 'SYS:standard',
          ignore: 'pid,hostname',
        },
      }
    : undefined,
  base: {
    pid: false,
  },
  timestamp: () => `,"time":"${new Date().toISOString()}"`,
});

// Create child loggers for different modules
export const createLogger = (module) => {
  return logger.child({ module });
};

export default logger;
