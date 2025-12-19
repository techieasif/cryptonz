import type { ExchangeId } from './exchange.js';
import type { OrderResult } from './order.js';

/**
 * Execution status
 */
export type ExecutionStatus =
  | 'pending' // Not yet started
  | 'executing' // Orders in flight
  | 'success' // Both legs filled
  | 'partial' // One leg filled, other failed
  | 'failed' // Both legs failed
  | 'unwinding'; // Closing partial position

/**
 * Result of an arbitrage execution attempt
 */
export interface ExecutionResult {
  opportunityId: string;
  status: ExecutionStatus;

  // Order details
  buyOrder: OrderResult | null;
  sellOrder: OrderResult | null;

  // Performance metrics
  requestedQuantity: string;
  executedQuantity: string;
  expectedSpreadBps: number; // What we expected
  actualSpreadBps: number; // What we got
  slippageBps: number; // Difference

  // P&L
  grossPnl: string; // Before fees
  totalFees: string;
  netPnl: string; // After fees

  // Timing
  startedAt: number;
  completedAt: number;
  executionTimeMs: number;

  // Error info
  error?: string;
}

/**
 * Trade record for persistence
 */
export interface TradeRecord {
  id: string;
  opportunityId: string;
  symbol: string;

  buyExchange: ExchangeId;
  buyOrderId: string;
  buyPrice: string;
  buyQuantity: string;
  buyFee: string;

  sellExchange: ExchangeId;
  sellOrderId: string;
  sellPrice: string;
  sellQuantity: string;
  sellFee: string;

  netPnl: string;
  status: ExecutionStatus;

  createdAt: Date;
  completedAt: Date | null;
}

/**
 * Partial fill strategy
 */
export type PartialFillStrategy = 'unwind' | 'retry' | 'manual';

/**
 * Unwind result when closing a partial position
 */
export interface UnwindResult {
  success: boolean;
  originalOrder: OrderResult;
  unwindOrder: OrderResult | null;
  netPnl: string;
  error?: string;
}
