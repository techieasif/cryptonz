import { EventEmitter } from 'eventemitter3';
import type { Redis } from 'ioredis';
import {
  type ExchangeId,
  type TickerUpdate,
  type BestBidAsk,
  createChildLogger,
  nowMs,
} from '@cryptonz/core';
import type { ExchangeConnector } from '@cryptonz/exchange-connectors';

/**
 * Aggregated price across all exchanges for a symbol
 */
export interface AggregatedPrice {
  symbol: string;
  prices: Map<ExchangeId, BestBidAsk>;
  bestBid: { exchangeId: ExchangeId; price: string; size: string } | null;
  bestAsk: { exchangeId: ExchangeId; price: string; size: string } | null;
  timestamp: number;
}

/**
 * Events emitted by PriceAggregator
 */
export interface PriceAggregatorEvents {
  priceUpdate: (update: AggregatedPrice) => void;
  exchangeUpdate: (exchangeId: ExchangeId, update: TickerUpdate) => void;
  stalePrice: (exchangeId: ExchangeId, symbol: string, ageMs: number) => void;
}

export interface PriceAggregatorConfig {
  /** Maximum age of a price before it's considered stale (ms) */
  stalePriceThresholdMs: number;
  /** Whether to publish prices to Redis */
  useRedis: boolean;
  /** Redis key prefix for price data */
  redisKeyPrefix: string;
}

const DEFAULT_CONFIG: PriceAggregatorConfig = {
  stalePriceThresholdMs: 5000, // 5 seconds
  useRedis: false,
  redisKeyPrefix: 'cryptonz:prices:',
};

/**
 * Aggregates prices from multiple exchanges and identifies best bid/ask
 */
export class PriceAggregator extends EventEmitter<PriceAggregatorEvents> {
  private readonly logger = createChildLogger('price-aggregator');
  private readonly config: PriceAggregatorConfig;
  private readonly connectors: Map<ExchangeId, ExchangeConnector> = new Map();
  private readonly prices: Map<string, Map<ExchangeId, BestBidAsk>> = new Map();
  private readonly subscribedSymbols: Set<string> = new Set();
  private redis: Redis | null = null;
  private staleCheckInterval: NodeJS.Timeout | null = null;

  constructor(config: Partial<PriceAggregatorConfig> = {}) {
    super();
    this.config = { ...DEFAULT_CONFIG, ...config };
  }

  /**
   * Set Redis client for pub/sub
   */
  setRedis(redis: Redis): void {
    this.redis = redis;
    this.logger.info('Redis client configured for price aggregator');
  }

  /**
   * Register an exchange connector
   */
  registerConnector(connector: ExchangeConnector): void {
    const exchangeId = connector.exchangeId;

    if (this.connectors.has(exchangeId)) {
      this.logger.warn({ exchangeId }, 'Connector already registered, replacing');
    }

    this.connectors.set(exchangeId, connector);

    // Listen to ticker updates from this connector
    connector.on('ticker', (update: TickerUpdate) => {
      this.handlePriceUpdate(update);
    });

    this.logger.info({ exchangeId }, 'Registered exchange connector');
  }

  /**
   * Subscribe to a symbol across all registered exchanges
   */
  async subscribe(symbol: string): Promise<void> {
    if (this.subscribedSymbols.has(symbol)) {
      this.logger.debug({ symbol }, 'Already subscribed to symbol');
      return;
    }

    this.logger.info({ symbol }, 'Subscribing to symbol across all exchanges');
    this.subscribedSymbols.add(symbol);

    // Initialize price map for this symbol
    this.prices.set(symbol, new Map());

    // Subscribe on all connectors
    const subscribePromises = Array.from(this.connectors.entries()).map(
      async ([exchangeId, connector]) => {
        try {
          await connector.subscribeTicker(symbol);
          this.logger.debug({ exchangeId, symbol }, 'Subscribed to ticker');
        } catch (error) {
          this.logger.error({ exchangeId, symbol, error }, 'Failed to subscribe to ticker');
        }
      }
    );

    await Promise.allSettled(subscribePromises);
  }

  /**
   * Unsubscribe from a symbol
   */
  async unsubscribe(symbol: string): Promise<void> {
    if (!this.subscribedSymbols.has(symbol)) {
      return;
    }

    this.logger.info({ symbol }, 'Unsubscribing from symbol');

    const unsubscribePromises = Array.from(this.connectors.entries()).map(
      async ([exchangeId, connector]) => {
        try {
          await connector.unsubscribeTicker(symbol);
        } catch (error) {
          this.logger.error({ exchangeId, symbol, error }, 'Failed to unsubscribe from ticker');
        }
      }
    );

    await Promise.allSettled(unsubscribePromises);

    this.subscribedSymbols.delete(symbol);
    this.prices.delete(symbol);
  }

  /**
   * Start the aggregator (begins stale price checking)
   */
  start(): void {
    this.logger.info('Starting price aggregator');

    // Check for stale prices every second
    this.staleCheckInterval = setInterval(() => {
      this.checkStalePrices();
    }, 1000);
  }

  /**
   * Stop the aggregator
   */
  stop(): void {
    this.logger.info('Stopping price aggregator');

    if (this.staleCheckInterval) {
      clearInterval(this.staleCheckInterval);
      this.staleCheckInterval = null;
    }
  }

  /**
   * Get current aggregated price for a symbol
   */
  getAggregatedPrice(symbol: string): AggregatedPrice | null {
    const symbolPrices = this.prices.get(symbol);
    if (!symbolPrices || symbolPrices.size === 0) {
      return null;
    }

    return this.buildAggregatedPrice(symbol, symbolPrices);
  }

  /**
   * Get price from a specific exchange
   */
  getExchangePrice(exchangeId: ExchangeId, symbol: string): BestBidAsk | null {
    const symbolPrices = this.prices.get(symbol);
    if (!symbolPrices) {
      return null;
    }

    return symbolPrices.get(exchangeId) ?? null;
  }

  /**
   * Get all subscribed symbols
   */
  getSubscribedSymbols(): string[] {
    return Array.from(this.subscribedSymbols);
  }

  /**
   * Get connected exchange IDs
   */
  getConnectedExchanges(): ExchangeId[] {
    return Array.from(this.connectors.keys()).filter((id) => {
      const connector = this.connectors.get(id);
      return connector?.isConnected();
    });
  }

  private handlePriceUpdate(update: TickerUpdate): void {
    const { exchangeId, symbol } = update;

    // Get or create symbol price map
    let symbolPrices = this.prices.get(symbol);
    if (!symbolPrices) {
      symbolPrices = new Map();
      this.prices.set(symbol, symbolPrices);
    }

    // Update the price
    const bidAsk: BestBidAsk = {
      bid: update.bid,
      bidSize: update.bidSize,
      ask: update.ask,
      askSize: update.askSize,
      timestamp: update.timestamp,
    };

    symbolPrices.set(exchangeId, bidAsk);

    // Emit individual exchange update
    this.emit('exchangeUpdate', exchangeId, update);

    // Build and emit aggregated price
    const aggregated = this.buildAggregatedPrice(symbol, symbolPrices);
    this.emit('priceUpdate', aggregated);

    // Optionally publish to Redis
    if (this.config.useRedis && this.redis) {
      this.publishToRedis(symbol, aggregated);
    }
  }

  private buildAggregatedPrice(
    symbol: string,
    symbolPrices: Map<ExchangeId, BestBidAsk>
  ): AggregatedPrice {
    let bestBid: AggregatedPrice['bestBid'] = null;
    let bestAsk: AggregatedPrice['bestAsk'] = null;

    for (const [exchangeId, price] of symbolPrices) {
      const bidPrice = parseFloat(price.bid);
      const askPrice = parseFloat(price.ask);

      // Track best bid (highest)
      if (!bestBid || bidPrice > parseFloat(bestBid.price)) {
        bestBid = {
          exchangeId,
          price: price.bid,
          size: price.bidSize,
        };
      }

      // Track best ask (lowest)
      if (!bestAsk || askPrice < parseFloat(bestAsk.price)) {
        bestAsk = {
          exchangeId,
          price: price.ask,
          size: price.askSize,
        };
      }
    }

    return {
      symbol,
      prices: new Map(symbolPrices),
      bestBid,
      bestAsk,
      timestamp: nowMs(),
    };
  }

  private checkStalePrices(): void {
    const now = nowMs();

    for (const [symbol, symbolPrices] of this.prices) {
      for (const [exchangeId, price] of symbolPrices) {
        const age = now - price.timestamp;

        if (age > this.config.stalePriceThresholdMs) {
          this.logger.warn({ exchangeId, symbol, ageMs: age }, 'Stale price detected');
          this.emit('stalePrice', exchangeId, symbol, age);

          // Remove stale price
          symbolPrices.delete(exchangeId);
        }
      }
    }
  }

  private async publishToRedis(symbol: string, aggregated: AggregatedPrice): Promise<void> {
    if (!this.redis) return;

    try {
      const key = `${this.config.redisKeyPrefix}${symbol}`;
      const data = {
        symbol: aggregated.symbol,
        bestBid: aggregated.bestBid,
        bestAsk: aggregated.bestAsk,
        timestamp: aggregated.timestamp,
        prices: Object.fromEntries(aggregated.prices),
      };

      await this.redis.set(key, JSON.stringify(data), 'EX', 10); // 10 second TTL
      await this.redis.publish(`${this.config.redisKeyPrefix}updates`, JSON.stringify(data));
    } catch (error) {
      this.logger.error({ error, symbol }, 'Failed to publish price to Redis');
    }
  }
}
