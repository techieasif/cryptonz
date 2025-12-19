import { pino, type Logger as PinoLogger, type LoggerOptions } from 'pino';

export type Logger = PinoLogger;
export type LogLevel = 'trace' | 'debug' | 'info' | 'warn' | 'error' | 'fatal';

export interface LoggerConfig {
  level: LogLevel;
  pretty: boolean;
  name?: string;
}

const defaultConfig: LoggerConfig = {
  level: 'info',
  pretty: process.env['NODE_ENV'] !== 'production',
};

let rootLogger: Logger | null = null;

/**
 * Initialize the root logger (call once at startup)
 */
export function initLogger(config: Partial<LoggerConfig> = {}): Logger {
  const finalConfig = { ...defaultConfig, ...config };

  const options: LoggerOptions = {
    level: finalConfig.level,
    name: finalConfig.name ?? 'cryptonz',
  };

  if (finalConfig.pretty) {
    // Pretty printing for development
    rootLogger = pino({
      ...options,
      transport: {
        target: 'pino-pretty',
        options: {
          colorize: true,
          translateTime: 'SYS:standard',
          ignore: 'pid,hostname',
        },
      },
    });
  } else {
    // JSON logging for production
    rootLogger = pino(options);
  }

  return rootLogger;
}

/**
 * Get the root logger instance
 */
export function getLogger(): Logger {
  if (!rootLogger) {
    // Auto-initialize with defaults if not initialized
    return initLogger();
  }
  return rootLogger;
}

/**
 * Create a child logger with a specific context
 */
export function createChildLogger(context: string, bindings?: Record<string, unknown>): Logger {
  const logger = getLogger();
  return logger.child({ context, ...bindings });
}
