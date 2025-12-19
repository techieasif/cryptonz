import type { ExchangeId } from './exchange.js';

/**
 * Detected arbitrage opportunity
 */
export interface ArbitrageOpportunity {
  id: string; // Unique opportunity ID
  symbol: string; // Trading pair, e.g., "ETH/USDC"

  // Where to buy (lower price)
  buyExchange: ExchangeId;
  buyPrice: string; // Best ask on buy exchange
  buySize: string; // Available size at ask

  // Where to sell (higher price)
  sellExchange: ExchangeId;
  sellPrice: string; // Best bid on sell exchange
  sellSize: string; // Available size at bid

  // Calculated metrics
  grossSpreadBps: number; // Spread before fees
  netSpreadBps: number; // Spread after estimated fees
  maxQuantity: string; // Min of buy/sell available sizes
  estimatedProfitUsd: string; // Estimated profit in USD

  // Timing
  detectedAt: number; // When opportunity was detected
  expiresAt: number; // When it's considered stale (usually ~100ms)
  priceTimestamp: number; // Timestamp of price data
}

/**
 * Opportunity validation result
 */
export interface OpportunityValidation {
  valid: boolean;
  reason?: string;
  adjustedQuantity?: string; // Quantity after risk adjustments
}

/**
 * Filter criteria for opportunities
 */
export interface OpportunityFilter {
  minSpreadBps: number;
  minQuantityUsd: number;
  maxQuantityUsd: number;
  excludeExchanges?: ExchangeId[];
}
