import type { ExchangeId } from './exchange.js';

/**
 * Normalized ticker update from any exchange
 */
export interface TickerUpdate {
  exchangeId: ExchangeId;
  symbol: string; // e.g., "ETH/USDC"
  bid: string; // Best bid price
  bidSize: string; // Size at best bid
  ask: string; // Best ask price
  askSize: string; // Size at best ask
  timestamp: number; // Unix timestamp in milliseconds
  localTimestamp: number; // When we received it locally
}

/**
 * Best bid/ask snapshot for quick access
 */
export interface BestBidAsk {
  bid: string;
  bidSize: string;
  ask: string;
  askSize: string;
  timestamp: number;
}

/**
 * Price data keyed by exchange
 */
export type PricesByExchange = Map<ExchangeId, TickerUpdate>;

/**
 * Calculate the mid price from best bid/ask
 */
export function calculateMidPrice(ticker: BestBidAsk): string {
  const bid = parseFloat(ticker.bid);
  const ask = parseFloat(ticker.ask);
  return ((bid + ask) / 2).toString();
}

/**
 * Calculate spread in basis points
 */
export function calculateSpreadBps(bid: string, ask: string): number {
  const bidNum = parseFloat(bid);
  const askNum = parseFloat(ask);
  if (bidNum === 0) return 0;
  return ((askNum - bidNum) / bidNum) * 10000;
}
