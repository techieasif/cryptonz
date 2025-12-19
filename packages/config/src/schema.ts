import { z } from 'zod';

/**
 * Binance exchange configuration
 */
const binanceConfigSchema = z.object({
  apiKey: z.string().min(1, 'Binance API key is required'),
  apiSecret: z.string().min(1, 'Binance API secret is required'),
  testnet: z.boolean().default(true),
});

/**
 * Bybit exchange configuration
 */
const bybitConfigSchema = z.object({
  apiKey: z.string().min(1, 'Bybit API key is required'),
  apiSecret: z.string().min(1, 'Bybit API secret is required'),
  testnet: z.boolean().default(true),
});

/**
 * Hyperliquid exchange configuration
 */
const hyperliquidConfigSchema = z.object({
  privateKey: z
    .string()
    .regex(/^0x[a-fA-F0-9]{64}$/, 'Invalid Ethereum private key format'),
  testnet: z.boolean().default(true),
});

/**
 * All exchanges configuration
 */
const exchangesConfigSchema = z.object({
  binance: binanceConfigSchema,
  bybit: bybitConfigSchema,
  hyperliquid: hyperliquidConfigSchema,
});

/**
 * Trading configuration
 */
const tradingConfigSchema = z.object({
  symbol: z.string().default('ETH/USDC'),
  minSpreadBps: z.number().min(1).max(1000).default(15),
  orderType: z.enum(['limit', 'market', 'ioc']).default('limit'),
  slippageToleranceBps: z.number().min(0).max(100).default(5),
  partialFillStrategy: z.enum(['unwind', 'retry', 'manual']).default('unwind'),
});

/**
 * Risk management configuration
 */
const riskConfigSchema = z.object({
  maxPositionSizeUsd: z.number().positive().default(10000),
  maxDailyLossUsd: z.number().positive().default(500),
  maxHourlyLossUsd: z.number().positive().default(100),
  minBalancePerExchange: z.number().positive().default(1000),
  maxConcurrentTrades: z.number().int().positive().default(1),
});

/**
 * Infrastructure configuration
 */
const infrastructureConfigSchema = z.object({
  redisUrl: z.string().url().default('redis://localhost:6379'),
  postgresUrl: z.string().url().default('postgres://cryptonz:cryptonz@localhost:5432/cryptonz'),
  metricsPort: z.number().int().min(1).max(65535).default(9090),
  healthPort: z.number().int().min(1).max(65535).default(8080),
});

/**
 * Logging configuration
 */
const loggingConfigSchema = z.object({
  level: z.enum(['trace', 'debug', 'info', 'warn', 'error', 'fatal']).default('info'),
  pretty: z.boolean().default(true),
});

/**
 * Complete application configuration schema
 */
export const appConfigSchema = z.object({
  exchanges: exchangesConfigSchema,
  trading: tradingConfigSchema,
  risk: riskConfigSchema,
  infrastructure: infrastructureConfigSchema,
  logging: loggingConfigSchema,
  nodeEnv: z.enum(['development', 'production', 'test']).default('development'),
});

/**
 * Application configuration type
 */
export type AppConfig = z.infer<typeof appConfigSchema>;

/**
 * Individual sub-config types
 */
export type BinanceConfig = z.infer<typeof binanceConfigSchema>;
export type BybitConfig = z.infer<typeof bybitConfigSchema>;
export type HyperliquidConfig = z.infer<typeof hyperliquidConfigSchema>;
export type ExchangesConfig = z.infer<typeof exchangesConfigSchema>;
export type TradingConfig = z.infer<typeof tradingConfigSchema>;
export type RiskConfig = z.infer<typeof riskConfigSchema>;
export type InfrastructureConfig = z.infer<typeof infrastructureConfigSchema>;
export type LoggingConfig = z.infer<typeof loggingConfigSchema>;
