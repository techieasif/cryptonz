import { EventEmitter } from 'eventemitter3';
import {
  type ExchangeId,
  createChildLogger,
  nowMs,
  bpsToDecimal,
  toDecimal,
  minDecimal,
} from '@cryptonz/core';
import { type AggregatedPrice, type PriceAggregator } from '@cryptonz/price-feed';

/**
 * A detected arbitrage opportunity
 */
export interface ArbitrageOpportunity {
  id: string;
  symbol: string;
  buyExchange: ExchangeId;
  buyPrice: string;
  buySize: string;
  sellExchange: ExchangeId;
  sellPrice: string;
  sellSize: string;
  grossSpreadBps: number;
  netSpreadBps: number;
  maxQuantity: string;
  estimatedProfitUsd: string;
  detectedAt: number;
  priceTimestamp: number;
}

/**
 * Exchange fee configuration
 */
export interface ExchangeFees {
  takerFee: number; // in bps (e.g., 10 = 0.10%)
  makerFee: number; // in bps
}

/**
 * Events emitted by OpportunityDetector
 */
export interface OpportunityDetectorEvents {
  opportunity: (opp: ArbitrageOpportunity) => void;
  filtered: (opp: ArbitrageOpportunity, reason: string) => void;
}

export interface OpportunityDetectorConfig {
  /** Minimum net spread in basis points to consider an opportunity */
  minNetSpreadBps: number;
  /** Maximum age of prices to consider valid (ms) */
  maxPriceAgeMs: number;
  /** Minimum quantity in USD to consider */
  minQuantityUsd: number;
  /** Exchange fees configuration */
  exchangeFees: Record<ExchangeId, ExchangeFees>;
}

const DEFAULT_FEES: Record<ExchangeId, ExchangeFees> = {
  binance: { takerFee: 10, makerFee: 10 }, // 0.10%
  bybit: { takerFee: 10, makerFee: 10 }, // 0.10%
  hyperliquid: { takerFee: 2.5, makerFee: 0.2 }, // 0.025% taker, 0.002% maker
};

const DEFAULT_CONFIG: OpportunityDetectorConfig = {
  minNetSpreadBps: 15,
  maxPriceAgeMs: 2000, // 2 seconds
  minQuantityUsd: 100,
  exchangeFees: DEFAULT_FEES,
};

/**
 * Detects arbitrage opportunities from aggregated price feeds
 */
export class OpportunityDetector extends EventEmitter<OpportunityDetectorEvents> {
  private readonly logger = createChildLogger('opportunity-detector');
  private readonly config: OpportunityDetectorConfig;
  private opportunityCounter = 0;

  constructor(config: Partial<OpportunityDetectorConfig> = {}) {
    super();
    this.config = {
      ...DEFAULT_CONFIG,
      ...config,
      exchangeFees: { ...DEFAULT_FEES, ...config.exchangeFees },
    };

    this.logger.info(
      { minNetSpreadBps: this.config.minNetSpreadBps },
      'Opportunity detector initialized'
    );
  }

  /**
   * Attach to a price aggregator and start detecting opportunities
   */
  attach(priceAggregator: PriceAggregator): void {
    priceAggregator.on('priceUpdate', (aggregated) => {
      this.analyzeOpportunity(aggregated);
    });

    this.logger.info('Attached to price aggregator');
  }

  /**
   * Manually analyze an aggregated price for opportunities
   */
  analyzeOpportunity(aggregated: AggregatedPrice): ArbitrageOpportunity | null {
    const { symbol, bestBid, bestAsk, prices, timestamp } = aggregated;

    // Need both best bid and ask from different exchanges
    if (!bestBid || !bestAsk) {
      return null;
    }

    // Opportunity exists when best bid (where we sell) > best ask (where we buy)
    // on different exchanges
    if (bestBid.exchangeId === bestAsk.exchangeId) {
      // Same exchange - no cross-exchange arbitrage
      return null;
    }

    const buyPrice = toDecimal(bestAsk.price);
    const sellPrice = toDecimal(bestBid.price);

    // Check if there's a positive spread (sell price > buy price)
    if (sellPrice.lte(buyPrice)) {
      return null;
    }

    // Calculate gross spread in bps
    const grossSpread = sellPrice.minus(buyPrice).div(buyPrice);
    const grossSpreadBps = grossSpread.mul(10000).toNumber();

    // Calculate fees
    const buyFees = this.getExchangeFees(bestAsk.exchangeId);
    const sellFees = this.getExchangeFees(bestBid.exchangeId);

    // Total fee = buy taker fee + sell taker fee (assuming we take liquidity on both sides)
    const totalFeeBps = buyFees.takerFee + sellFees.takerFee;
    const netSpreadBps = grossSpreadBps - totalFeeBps;

    // Check minimum spread
    if (netSpreadBps < this.config.minNetSpreadBps) {
      return null;
    }

    // Calculate max quantity (limited by available size on both sides)
    const maxQuantity = minDecimal(bestBid.size, bestAsk.size);

    // Calculate estimated profit in USD
    const netSpreadDecimal = bpsToDecimal(netSpreadBps);
    const avgPrice = buyPrice.plus(sellPrice).div(2);
    const tradeValueUsd = toDecimal(maxQuantity).mul(avgPrice);
    const estimatedProfitUsd = tradeValueUsd.mul(netSpreadDecimal);

    // Check minimum quantity
    if (tradeValueUsd.lt(this.config.minQuantityUsd)) {
      return null;
    }

    // Check price freshness
    const now = nowMs();
    const buyPriceData = prices.get(bestAsk.exchangeId);
    const sellPriceData = prices.get(bestBid.exchangeId);

    if (buyPriceData && now - buyPriceData.timestamp > this.config.maxPriceAgeMs) {
      this.logger.debug(
        { exchangeId: bestAsk.exchangeId, age: now - buyPriceData.timestamp },
        'Buy price too stale'
      );
      return null;
    }

    if (sellPriceData && now - sellPriceData.timestamp > this.config.maxPriceAgeMs) {
      this.logger.debug(
        { exchangeId: bestBid.exchangeId, age: now - sellPriceData.timestamp },
        'Sell price too stale'
      );
      return null;
    }

    // Build opportunity
    const opportunity: ArbitrageOpportunity = {
      id: this.generateOpportunityId(),
      symbol,
      buyExchange: bestAsk.exchangeId,
      buyPrice: bestAsk.price,
      buySize: bestAsk.size,
      sellExchange: bestBid.exchangeId,
      sellPrice: bestBid.price,
      sellSize: bestBid.size,
      grossSpreadBps,
      netSpreadBps,
      maxQuantity: maxQuantity.toFixed(8),
      estimatedProfitUsd: estimatedProfitUsd.toFixed(2),
      detectedAt: now,
      priceTimestamp: timestamp,
    };

    this.logger.info(
      {
        id: opportunity.id,
        symbol,
        buyExchange: opportunity.buyExchange,
        sellExchange: opportunity.sellExchange,
        netSpreadBps: opportunity.netSpreadBps.toFixed(2),
        estimatedProfitUsd: opportunity.estimatedProfitUsd,
      },
      'Arbitrage opportunity detected'
    );

    this.emit('opportunity', opportunity);
    return opportunity;
  }

  /**
   * Get configured fees for an exchange
   */
  getExchangeFees(exchangeId: ExchangeId): ExchangeFees {
    return this.config.exchangeFees[exchangeId] ?? { takerFee: 10, makerFee: 10 };
  }

  /**
   * Update fee configuration for an exchange
   */
  setExchangeFees(exchangeId: ExchangeId, fees: ExchangeFees): void {
    this.config.exchangeFees[exchangeId] = fees;
    this.logger.info({ exchangeId, fees }, 'Updated exchange fees');
  }

  /**
   * Calculate the break-even spread for a given exchange pair
   */
  calculateBreakEvenSpread(buyExchange: ExchangeId, sellExchange: ExchangeId): number {
    const buyFees = this.getExchangeFees(buyExchange);
    const sellFees = this.getExchangeFees(sellExchange);
    return buyFees.takerFee + sellFees.takerFee;
  }

  private generateOpportunityId(): string {
    return `opp-${Date.now()}-${++this.opportunityCounter}`;
  }
}
