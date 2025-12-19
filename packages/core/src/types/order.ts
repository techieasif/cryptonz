import type { ExchangeId } from './exchange.js';

/**
 * Order side
 */
export type OrderSide = 'buy' | 'sell';

/**
 * Order type
 */
export type OrderType = 'limit' | 'market' | 'ioc'; // IOC = Immediate-or-Cancel

/**
 * Order status
 */
export type OrderStatus =
  | 'pending' // Not yet submitted
  | 'open' // Submitted, waiting for fill
  | 'partially_filled' // Some quantity filled
  | 'filled' // Completely filled
  | 'cancelled' // Cancelled by user or system
  | 'rejected' // Rejected by exchange
  | 'expired'; // IOC/FOK expired

/**
 * Time in force
 */
export type TimeInForce = 'GTC' | 'IOC' | 'FOK';

/**
 * New order request
 */
export interface NewOrder {
  symbol: string;
  side: OrderSide;
  type: OrderType;
  price?: string; // Required for limit orders
  quantity: string;
  timeInForce?: TimeInForce;
  clientOrderId?: string; // Optional client-side ID
}

/**
 * Order result from exchange
 */
export interface OrderResult {
  exchangeId: ExchangeId;
  orderId: string;
  clientOrderId?: string | undefined;
  symbol: string;
  side: OrderSide;
  type: OrderType;
  status: OrderStatus;
  price: string; // Requested price
  avgPrice: string; // Actual fill price
  quantity: string; // Requested quantity
  filledQuantity: string; // Filled quantity
  remainingQuantity: string;
  fee: string; // Total fee paid
  feeAsset: string; // Fee currency
  createdAt: number;
  updatedAt: number;
}

/**
 * Order update event
 */
export interface OrderUpdate {
  exchangeId: ExchangeId;
  orderId: string;
  clientOrderId?: string | undefined;
  status: OrderStatus;
  filledQuantity: string;
  avgPrice: string;
  timestamp: number;
}
