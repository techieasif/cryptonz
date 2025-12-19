import { EventEmitter } from 'eventemitter3';
import {
  type ExchangeId,
  type ConnectionStatus,
  type TickerUpdate,
  type BestBidAsk,
  type Balance,
  type NewOrder,
  type OrderResult,
  type OrderUpdate,
  createChildLogger,
  type Logger,
  sleep,
  WS_RECONNECT,
} from '@cryptonz/core';

export interface ConnectorEvents {
  ticker: (update: TickerUpdate) => void;
  orderUpdate: (update: OrderUpdate) => void;
  balanceUpdate: (balance: Balance) => void;
  connected: () => void;
  disconnected: () => void;
  reconnecting: (attempt: number) => void;
  error: (error: Error) => void;
}

export interface ConnectorConfig {
  testnet: boolean;
  reconnect?: {
    maxAttempts: number;
    baseDelayMs: number;
    maxDelayMs: number;
    multiplier: number;
  };
}

/**
 * Abstract base class for all exchange connectors.
 * Provides common functionality for WebSocket management, reconnection logic,
 * and defines the interface that all connectors must implement.
 */
export abstract class ExchangeConnector extends EventEmitter<ConnectorEvents> {
  abstract readonly exchangeId: ExchangeId;

  protected status: ConnectionStatus = 'disconnected';
  protected reconnectAttempts = 0;
  protected readonly config: ConnectorConfig;
  protected logger: Logger;

  // Price cache
  protected readonly prices: Map<string, BestBidAsk> = new Map();

  // Subscribed symbols
  protected readonly subscribedSymbols: Set<string> = new Set();

  constructor(config: ConnectorConfig) {
    super();
    this.config = {
      ...config,
      reconnect: config.reconnect ?? WS_RECONNECT,
    };
    this.logger = createChildLogger('connector');
  }

  // ─────────────────────────────────────────────────────────────────────────────
  // Connection Lifecycle (must be implemented by subclasses)
  // ─────────────────────────────────────────────────────────────────────────────

  /**
   * Establish connection to the exchange
   */
  abstract connect(): Promise<void>;

  /**
   * Gracefully disconnect from the exchange
   */
  abstract disconnect(): Promise<void>;

  /**
   * Check if connected to the exchange
   */
  isConnected(): boolean {
    return this.status === 'connected';
  }

  /**
   * Get current connection status
   */
  getStatus(): ConnectionStatus {
    return this.status;
  }

  // ─────────────────────────────────────────────────────────────────────────────
  // Market Data (must be implemented by subclasses)
  // ─────────────────────────────────────────────────────────────────────────────

  /**
   * Subscribe to ticker updates for a symbol
   * @param symbol Unified symbol (e.g., "ETH/USDC")
   */
  abstract subscribeTicker(symbol: string): Promise<void>;

  /**
   * Unsubscribe from ticker updates
   * @param symbol Unified symbol
   */
  abstract unsubscribeTicker(symbol: string): Promise<void>;

  /**
   * Get the latest best bid/ask for a symbol
   * @param symbol Unified symbol
   * @returns Best bid/ask or null if not available
   */
  getBestBidAsk(symbol: string): BestBidAsk | null {
    return this.prices.get(symbol) ?? null;
  }

  /**
   * Get all cached prices
   */
  getAllPrices(): Map<string, BestBidAsk> {
    return new Map(this.prices);
  }

  // ─────────────────────────────────────────────────────────────────────────────
  // Account & Trading (must be implemented by subclasses)
  // ─────────────────────────────────────────────────────────────────────────────

  /**
   * Get balance for a specific asset
   * @param asset Asset symbol (e.g., "USDC", "ETH")
   */
  abstract getBalance(asset: string): Promise<Balance>;

  /**
   * Get all balances
   */
  abstract getBalances(): Promise<Balance[]>;

  /**
   * Place a new order
   * @param order Order details
   */
  abstract placeOrder(order: NewOrder): Promise<OrderResult>;

  /**
   * Cancel an existing order
   * @param orderId Exchange order ID
   * @param symbol Symbol (required by some exchanges)
   */
  abstract cancelOrder(orderId: string, symbol?: string): Promise<void>;

  /**
   * Get current status of an order
   * @param orderId Exchange order ID
   * @param symbol Symbol (required by some exchanges)
   */
  abstract getOrderStatus(orderId: string, symbol?: string): Promise<OrderResult>;

  // ─────────────────────────────────────────────────────────────────────────────
  // Reconnection Logic (shared implementation)
  // ─────────────────────────────────────────────────────────────────────────────

  /**
   * Handle disconnection and attempt to reconnect
   */
  protected async handleDisconnect(): Promise<void> {
    if (this.status === 'disconnected') {
      return; // Already handling disconnect or intentionally disconnected
    }

    this.status = 'reconnecting';
    const reconnectConfig = this.config.reconnect!;

    if (this.reconnectAttempts >= reconnectConfig.maxAttempts) {
      this.logger.error(
        { exchangeId: this.exchangeId, attempts: this.reconnectAttempts },
        'Max reconnection attempts exceeded'
      );
      this.emit('error', new Error('Max reconnection attempts exceeded'));
      this.status = 'disconnected';
      this.emit('disconnected');
      return;
    }

    this.reconnectAttempts++;
    const delay = Math.min(
      reconnectConfig.baseDelayMs * Math.pow(reconnectConfig.multiplier, this.reconnectAttempts - 1),
      reconnectConfig.maxDelayMs
    );

    this.logger.warn(
      {
        exchangeId: this.exchangeId,
        attempt: this.reconnectAttempts,
        delayMs: delay,
      },
      'Reconnecting to exchange'
    );

    this.emit('reconnecting', this.reconnectAttempts);

    await sleep(delay);

    try {
      await this.connect();
      this.reconnectAttempts = 0;
      this.logger.info({ exchangeId: this.exchangeId }, 'Reconnected successfully');

      // Re-subscribe to all symbols
      for (const symbol of this.subscribedSymbols) {
        await this.subscribeTicker(symbol);
      }
    } catch (error) {
      this.logger.error(
        { exchangeId: this.exchangeId, error },
        'Reconnection attempt failed'
      );
      await this.handleDisconnect();
    }
  }

  /**
   * Update the price cache and emit ticker event
   */
  protected updatePrice(symbol: string, update: TickerUpdate): void {
    this.prices.set(symbol, {
      bid: update.bid,
      bidSize: update.bidSize,
      ask: update.ask,
      askSize: update.askSize,
      timestamp: update.timestamp,
    });
    this.emit('ticker', update);
  }

  /**
   * Set connection status and emit appropriate events
   */
  protected setStatus(status: ConnectionStatus): void {
    const previousStatus = this.status;
    this.status = status;

    if (status === 'connected' && previousStatus !== 'connected') {
      this.emit('connected');
    } else if (status === 'disconnected' && previousStatus !== 'disconnected') {
      this.emit('disconnected');
    }
  }
}
