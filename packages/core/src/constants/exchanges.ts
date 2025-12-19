import type { ExchangeId } from '../types/exchange.js';

/**
 * Exchange WebSocket endpoints
 */
export const EXCHANGE_WS_ENDPOINTS: Record<ExchangeId, { mainnet: string; testnet: string }> = {
  binance: {
    mainnet: 'wss://stream.binance.com:9443/ws',
    testnet: 'wss://testnet.binance.vision/ws',
  },
  bybit: {
    mainnet: 'wss://stream.bybit.com/v5/public/spot',
    testnet: 'wss://stream-testnet.bybit.com/v5/public/spot',
  },
  hyperliquid: {
    mainnet: 'wss://api.hyperliquid.xyz/ws',
    testnet: 'wss://api.hyperliquid-testnet.xyz/ws',
  },
};

/**
 * Exchange REST API endpoints
 */
export const EXCHANGE_REST_ENDPOINTS: Record<ExchangeId, { mainnet: string; testnet: string }> = {
  binance: {
    mainnet: 'https://api.binance.com',
    testnet: 'https://testnet.binance.vision',
  },
  bybit: {
    mainnet: 'https://api.bybit.com',
    testnet: 'https://api-testnet.bybit.com',
  },
  hyperliquid: {
    mainnet: 'https://api.hyperliquid.xyz',
    testnet: 'https://api.hyperliquid-testnet.xyz',
  },
};

/**
 * Symbol mapping between our format and exchange-specific formats
 */
export const SYMBOL_MAP: Record<ExchangeId, Record<string, string>> = {
  binance: {
    'ETH/USDC': 'ETHUSDC',
    'BTC/USDC': 'BTCUSDC',
    'SOL/USDC': 'SOLUSDC',
  },
  bybit: {
    'ETH/USDC': 'ETHUSDC',
    'BTC/USDC': 'BTCUSDC',
    'SOL/USDC': 'SOLUSDC',
  },
  hyperliquid: {
    'ETH/USDC': 'ETH',
    'BTC/USDC': 'BTC',
    'SOL/USDC': 'SOL',
  },
};

/**
 * Reverse symbol mapping (exchange format to our format)
 */
export function toUnifiedSymbol(exchangeId: ExchangeId, exchangeSymbol: string): string | undefined {
  const map = SYMBOL_MAP[exchangeId];
  if (!map) return undefined;

  for (const [unified, exchange] of Object.entries(map)) {
    if (exchange === exchangeSymbol) return unified;
  }
  return undefined;
}

/**
 * Convert unified symbol to exchange-specific format
 */
export function toExchangeSymbol(exchangeId: ExchangeId, unifiedSymbol: string): string | undefined {
  return SYMBOL_MAP[exchangeId]?.[unifiedSymbol];
}
