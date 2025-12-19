import { config as dotenvConfig } from 'dotenv';
import { appConfigSchema, type AppConfig } from './schema.js';

/**
 * Load configuration from environment variables
 */
export function loadConfig(envPath?: string): AppConfig {
  // Load .env file
  if (envPath) {
    dotenvConfig({ path: envPath });
  } else {
    dotenvConfig();
  }

  const rawConfig = {
    exchanges: {
      binance: {
        apiKey: process.env['BINANCE_API_KEY'] ?? '',
        apiSecret: process.env['BINANCE_API_SECRET'] ?? '',
        testnet: process.env['BINANCE_TESTNET'] !== 'false',
      },
      bybit: {
        apiKey: process.env['BYBIT_API_KEY'] ?? '',
        apiSecret: process.env['BYBIT_API_SECRET'] ?? '',
        testnet: process.env['BYBIT_TESTNET'] !== 'false',
      },
      hyperliquid: {
        privateKey: process.env['HYPERLIQUID_PRIVATE_KEY'] ?? '',
        testnet: process.env['HYPERLIQUID_TESTNET'] !== 'false',
      },
    },
    trading: {
      symbol: process.env['TRADING_SYMBOL'],
      minSpreadBps: parseNumber(process.env['MIN_SPREAD_BPS']),
      orderType: process.env['ORDER_TYPE'],
      slippageToleranceBps: parseNumber(process.env['SLIPPAGE_TOLERANCE_BPS']),
      partialFillStrategy: process.env['PARTIAL_FILL_STRATEGY'],
    },
    risk: {
      maxPositionSizeUsd: parseNumber(process.env['MAX_POSITION_SIZE_USD']),
      maxDailyLossUsd: parseNumber(process.env['MAX_DAILY_LOSS_USD']),
      maxHourlyLossUsd: parseNumber(process.env['MAX_HOURLY_LOSS_USD']),
      minBalancePerExchange: parseNumber(process.env['MIN_BALANCE_PER_EXCHANGE']),
      maxConcurrentTrades: parseNumber(process.env['MAX_CONCURRENT_TRADES']),
    },
    infrastructure: {
      redisUrl: process.env['REDIS_URL'],
      postgresUrl: process.env['POSTGRES_URL'],
      metricsPort: parseNumber(process.env['METRICS_PORT']),
      healthPort: parseNumber(process.env['HEALTH_PORT']),
    },
    logging: {
      level: process.env['LOG_LEVEL'],
      pretty: process.env['LOG_PRETTY'] !== 'false',
    },
    nodeEnv: process.env['NODE_ENV'],
  };

  // Validate and parse with Zod
  const result = appConfigSchema.safeParse(rawConfig);

  if (!result.success) {
    const errors = result.error.errors
      .map((e) => `  - ${e.path.join('.')}: ${e.message}`)
      .join('\n');
    throw new Error(`Configuration validation failed:\n${errors}`);
  }

  return result.data;
}

/**
 * Parse a string to number, returning undefined if invalid
 */
function parseNumber(value: string | undefined): number | undefined {
  if (value === undefined || value === '') return undefined;
  const num = Number(value);
  return isNaN(num) ? undefined : num;
}

/**
 * Validate that config is complete enough to run
 */
export function validateConfigForRun(config: AppConfig): void {
  const errors: string[] = [];

  // Check that at least one exchange is configured
  if (!config.exchanges.binance.apiKey && !config.exchanges.bybit.apiKey) {
    errors.push('At least one CEX (Binance or Bybit) must be configured');
  }

  if (!config.exchanges.hyperliquid.privateKey) {
    errors.push('Hyperliquid private key is required');
  }

  if (errors.length > 0) {
    throw new Error(`Configuration incomplete for running:\n${errors.map((e) => `  - ${e}`).join('\n')}`);
  }
}

/**
 * Create a masked version of config for logging (hide secrets)
 */
export function maskConfig(config: AppConfig): Record<string, unknown> {
  return {
    exchanges: {
      binance: {
        apiKey: config.exchanges.binance.apiKey ? '***' : '(not set)',
        testnet: config.exchanges.binance.testnet,
      },
      bybit: {
        apiKey: config.exchanges.bybit.apiKey ? '***' : '(not set)',
        testnet: config.exchanges.bybit.testnet,
      },
      hyperliquid: {
        privateKey: config.exchanges.hyperliquid.privateKey ? '***' : '(not set)',
        testnet: config.exchanges.hyperliquid.testnet,
      },
    },
    trading: config.trading,
    risk: config.risk,
    infrastructure: {
      redisUrl: config.infrastructure.redisUrl,
      postgresUrl: config.infrastructure.postgresUrl.replace(/:([^:@]+)@/, ':***@'),
      metricsPort: config.infrastructure.metricsPort,
      healthPort: config.infrastructure.healthPort,
    },
    logging: config.logging,
    nodeEnv: config.nodeEnv,
  };
}
