import type { ExchangeId, ExchangeFees } from '../types/exchange.js';

/**
 * Trading fee structures per exchange (conservative estimates)
 * Actual fees may be lower with VIP tiers or maker rebates
 */
export const TRADING_FEES: Record<ExchangeId, ExchangeFees> = {
  binance: {
    maker: 0.001, // 10 bps
    taker: 0.001, // 10 bps
  },
  bybit: {
    maker: 0.001, // 10 bps
    taker: 0.001, // 10 bps
  },
  hyperliquid: {
    maker: 0.0002, // 2 bps
    taker: 0.0005, // 5 bps
  },
};

/**
 * Minimum order sizes per exchange (in quote currency, e.g., USDC)
 */
export const MIN_ORDER_SIZE_USD: Record<ExchangeId, number> = {
  binance: 10,
  bybit: 10,
  hyperliquid: 10,
};

/**
 * Maximum order sizes per exchange (safety limit)
 */
export const MAX_ORDER_SIZE_USD: Record<ExchangeId, number> = {
  binance: 100000,
  bybit: 100000,
  hyperliquid: 100000,
};

/**
 * Price decimals for each symbol
 */
export const PRICE_DECIMALS: Record<string, number> = {
  'ETH/USDC': 2,
  'BTC/USDC': 2,
  'SOL/USDC': 4,
};

/**
 * Quantity decimals for each symbol
 */
export const QUANTITY_DECIMALS: Record<string, number> = {
  'ETH/USDC': 4,
  'BTC/USDC': 6,
  'SOL/USDC': 2,
};

/**
 * Default opportunity staleness threshold (ms)
 * After this time, opportunity is considered stale and should not be executed
 */
export const OPPORTUNITY_STALE_MS = 100;

/**
 * Default WebSocket ping interval (ms)
 */
export const WS_PING_INTERVAL_MS = 30000;

/**
 * Default WebSocket reconnection settings
 */
export const WS_RECONNECT = {
  maxAttempts: 10,
  baseDelayMs: 1000,
  maxDelayMs: 30000,
  multiplier: 2,
};
