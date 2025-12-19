/**
 * Supported exchange identifiers
 */
export const EXCHANGE_IDS = ['binance', 'bybit', 'hyperliquid'] as const;
export type ExchangeId = (typeof EXCHANGE_IDS)[number];

/**
 * Exchange connection status
 */
export type ConnectionStatus = 'disconnected' | 'connecting' | 'connected' | 'reconnecting';

/**
 * Exchange configuration
 */
export interface ExchangeConfig {
  exchangeId: ExchangeId;
  apiKey?: string;
  apiSecret?: string;
  privateKey?: string; // For Hyperliquid (Ethereum wallet)
  testnet: boolean;
}

/**
 * Asset balance on an exchange
 */
export interface Balance {
  asset: string;
  free: string; // Available for trading
  locked: string; // In open orders
  total: string; // free + locked
}

/**
 * Exchange trading fees (in decimal, e.g., 0.001 = 10 bps)
 */
export interface ExchangeFees {
  maker: number;
  taker: number;
}

/**
 * Default fee structures per exchange
 * These are conservative estimates; actual fees depend on VIP level
 */
export const DEFAULT_EXCHANGE_FEES: Record<ExchangeId, ExchangeFees> = {
  binance: { maker: 0.001, taker: 0.001 }, // 10 bps
  bybit: { maker: 0.001, taker: 0.001 }, // 10 bps
  hyperliquid: { maker: 0.0002, taker: 0.0005 }, // 2/5 bps
};
