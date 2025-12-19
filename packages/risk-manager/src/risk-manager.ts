import { Decimal } from 'decimal.js';
import { EventEmitter } from 'eventemitter3';
import {
  type ExchangeId,
  type Balance,
  createChildLogger,
  nowMs,
  toDecimal,
} from '@cryptonz/core';
import type { ArbitrageOpportunity } from '@cryptonz/opportunity-detector';

/**
 * Risk check result
 */
export interface RiskCheckResult {
  approved: boolean;
  reason?: string;
  adjustedQuantity?: string;
}

/**
 * Trade execution result for tracking P&L
 */
export interface TradeResult {
  opportunityId: string;
  symbol: string;
  buyExchange: ExchangeId;
  sellExchange: ExchangeId;
  quantity: string;
  grossPnl: string;
  fees: string;
  netPnl: string;
  success: boolean;
  timestamp: number;
}

/**
 * Risk manager events
 */
export interface RiskManagerEvents {
  riskCheckFailed: (opportunity: ArbitrageOpportunity, reason: string) => void;
  circuitBreakerTripped: (reason: string) => void;
  circuitBreakerReset: () => void;
  dailyLimitReached: (loss: string) => void;
  hourlyLimitReached: (loss: string) => void;
}

/**
 * Risk manager configuration
 */
export interface RiskManagerConfig {
  maxPositionSizeUsd: number;
  maxDailyLossUsd: number;
  maxHourlyLossUsd: number;
  minBalancePerExchange: number;
  maxConcurrentTrades: number;
  circuitBreakerConsecutiveFailures: number;
  circuitBreakerCooldownMs: number;
}

const DEFAULT_CONFIG: RiskManagerConfig = {
  maxPositionSizeUsd: 10000,
  maxDailyLossUsd: 500,
  maxHourlyLossUsd: 100,
  minBalancePerExchange: 1000,
  maxConcurrentTrades: 1,
  circuitBreakerConsecutiveFailures: 3,
  circuitBreakerCooldownMs: 300000, // 5 minutes
};

/**
 * Manages risk controls for arbitrage trading
 */
export class RiskManager extends EventEmitter<RiskManagerEvents> {
  private readonly logger = createChildLogger('risk-manager');
  private readonly config: RiskManagerConfig;

  // Tracking state
  private dailyPnl = new Decimal(0);
  private hourlyPnl = new Decimal(0);
  private lastHourReset: number;
  private lastDayReset: number;
  private consecutiveFailures = 0;
  private currentTrades = 0;
  private circuitBreakerTripped = false;
  private circuitBreakerTripTime: number | null = null;

  // Balance cache
  private readonly balanceCache: Map<ExchangeId, Map<string, Balance>> = new Map();
  private readonly balanceCacheExpiry: Map<ExchangeId, number> = new Map();
  private readonly BALANCE_CACHE_TTL_MS = 10000; // 10 seconds

  constructor(config: Partial<RiskManagerConfig> = {}) {
    super();
    this.config = { ...DEFAULT_CONFIG, ...config };

    const now = nowMs();
    this.lastHourReset = now;
    this.lastDayReset = now;

    this.logger.info({ config: this.config }, 'Risk manager initialized');
  }

  /**
   * Check if an opportunity passes all risk checks
   */
  async checkOpportunity(
    opportunity: ArbitrageOpportunity,
    getBalance: (exchangeId: ExchangeId, asset: string) => Promise<Balance>
  ): Promise<RiskCheckResult> {
    // Reset hourly/daily counters if needed
    this.resetCountersIfNeeded();

    // Check circuit breaker
    if (this.circuitBreakerTripped) {
      const cooldownRemaining = this.circuitBreakerTripTime
        ? this.config.circuitBreakerCooldownMs - (nowMs() - this.circuitBreakerTripTime)
        : 0;

      if (cooldownRemaining > 0) {
        const reason = `Circuit breaker active, ${Math.ceil(cooldownRemaining / 1000)}s remaining`;
        this.emit('riskCheckFailed', opportunity, reason);
        return { approved: false, reason };
      }

      // Auto-reset circuit breaker after cooldown
      this.resetCircuitBreaker();
    }

    // Check concurrent trades
    if (this.currentTrades >= this.config.maxConcurrentTrades) {
      const reason = `Max concurrent trades (${this.config.maxConcurrentTrades}) reached`;
      this.emit('riskCheckFailed', opportunity, reason);
      return { approved: false, reason };
    }

    // Check daily loss limit
    if (this.dailyPnl.lt(-this.config.maxDailyLossUsd)) {
      const reason = `Daily loss limit ($${this.config.maxDailyLossUsd}) exceeded`;
      this.emit('riskCheckFailed', opportunity, reason);
      this.emit('dailyLimitReached', this.dailyPnl.toString());
      return { approved: false, reason };
    }

    // Check hourly loss limit
    if (this.hourlyPnl.lt(-this.config.maxHourlyLossUsd)) {
      const reason = `Hourly loss limit ($${this.config.maxHourlyLossUsd}) exceeded`;
      this.emit('riskCheckFailed', opportunity, reason);
      this.emit('hourlyLimitReached', this.hourlyPnl.toString());
      return { approved: false, reason };
    }

    // Calculate trade size in USD
    const avgPrice = toDecimal(opportunity.buyPrice)
      .plus(opportunity.sellPrice)
      .div(2);
    const maxQuantity = toDecimal(opportunity.maxQuantity);
    const tradeSizeUsd = maxQuantity.mul(avgPrice);

    // Check position size limit
    let adjustedQuantity = maxQuantity;
    if (tradeSizeUsd.gt(this.config.maxPositionSizeUsd)) {
      adjustedQuantity = new Decimal(this.config.maxPositionSizeUsd).div(avgPrice);
      this.logger.debug(
        {
          original: maxQuantity.toString(),
          adjusted: adjustedQuantity.toString(),
          maxUsd: this.config.maxPositionSizeUsd,
        },
        'Adjusted quantity due to position size limit'
      );
    }

    // Check balances on both exchanges
    const buyBalance = await this.getBalanceWithCache(
      opportunity.buyExchange,
      'USDC',
      getBalance
    );
    const baseAsset = opportunity.symbol.split('/')[0] ?? opportunity.symbol;
    const sellBalance = await this.getBalanceWithCache(
      opportunity.sellExchange,
      baseAsset, // e.g., 'ETH' from 'ETH/USDC'
      getBalance
    );

    // Check buy exchange has enough USDC
    const requiredUsdc = adjustedQuantity.mul(opportunity.buyPrice);
    const availableUsdc = toDecimal(buyBalance.free);

    if (availableUsdc.lt(this.config.minBalancePerExchange)) {
      const reason = `Buy exchange (${opportunity.buyExchange}) balance below minimum ($${this.config.minBalancePerExchange})`;
      this.emit('riskCheckFailed', opportunity, reason);
      return { approved: false, reason };
    }

    if (availableUsdc.lt(requiredUsdc)) {
      // Adjust quantity based on available balance
      const maxAffordable = availableUsdc.div(opportunity.buyPrice);
      if (maxAffordable.lt(adjustedQuantity)) {
        adjustedQuantity = maxAffordable.mul(0.98); // 2% buffer
        this.logger.debug(
          { adjusted: adjustedQuantity.toString(), available: availableUsdc.toString() },
          'Adjusted quantity due to buy exchange balance'
        );
      }
    }

    // Check sell exchange has enough base asset
    const availableBase = toDecimal(sellBalance.free);
    if (availableBase.lt(adjustedQuantity)) {
      // Adjust quantity based on available balance
      adjustedQuantity = availableBase.mul(0.98); // 2% buffer
      this.logger.debug(
        { adjusted: adjustedQuantity.toString(), available: availableBase.toString() },
        'Adjusted quantity due to sell exchange balance'
      );
    }

    // Final check - ensure adjusted quantity is still meaningful
    const finalTradeSizeUsd = adjustedQuantity.mul(avgPrice);
    if (finalTradeSizeUsd.lt(100)) {
      const reason = `Trade size too small after adjustments ($${finalTradeSizeUsd.toFixed(2)})`;
      this.emit('riskCheckFailed', opportunity, reason);
      return { approved: false, reason };
    }

    this.logger.info(
      {
        opportunityId: opportunity.id,
        originalQuantity: opportunity.maxQuantity,
        adjustedQuantity: adjustedQuantity.toFixed(8),
        tradeSizeUsd: finalTradeSizeUsd.toFixed(2),
      },
      'Opportunity passed risk checks'
    );

    return {
      approved: true,
      adjustedQuantity: adjustedQuantity.toFixed(8),
    };
  }

  /**
   * Record trade start (increment concurrent trades counter)
   */
  tradeStarted(): void {
    this.currentTrades++;
    this.logger.debug({ currentTrades: this.currentTrades }, 'Trade started');
  }

  /**
   * Record trade completion
   */
  tradeCompleted(result: TradeResult): void {
    this.currentTrades = Math.max(0, this.currentTrades - 1);

    const netPnl = toDecimal(result.netPnl);
    this.dailyPnl = this.dailyPnl.plus(netPnl);
    this.hourlyPnl = this.hourlyPnl.plus(netPnl);

    if (result.success) {
      this.consecutiveFailures = 0;
    } else {
      this.consecutiveFailures++;

      if (this.consecutiveFailures >= this.config.circuitBreakerConsecutiveFailures) {
        this.tripCircuitBreaker(`${this.consecutiveFailures} consecutive failures`);
      }
    }

    this.logger.info(
      {
        opportunityId: result.opportunityId,
        success: result.success,
        netPnl: result.netPnl,
        dailyPnl: this.dailyPnl.toString(),
        hourlyPnl: this.hourlyPnl.toString(),
        consecutiveFailures: this.consecutiveFailures,
      },
      'Trade completed'
    );
  }

  /**
   * Manually trip the circuit breaker
   */
  tripCircuitBreaker(reason: string): void {
    if (this.circuitBreakerTripped) return;

    this.circuitBreakerTripped = true;
    this.circuitBreakerTripTime = nowMs();

    this.logger.warn({ reason }, 'Circuit breaker tripped');
    this.emit('circuitBreakerTripped', reason);
  }

  /**
   * Reset the circuit breaker
   */
  resetCircuitBreaker(): void {
    if (!this.circuitBreakerTripped) return;

    this.circuitBreakerTripped = false;
    this.circuitBreakerTripTime = null;
    this.consecutiveFailures = 0;

    this.logger.info('Circuit breaker reset');
    this.emit('circuitBreakerReset');
  }

  /**
   * Update balance cache
   */
  updateBalanceCache(exchangeId: ExchangeId, balances: Balance[]): void {
    const exchangeBalances = new Map<string, Balance>();
    for (const balance of balances) {
      exchangeBalances.set(balance.asset, balance);
    }
    this.balanceCache.set(exchangeId, exchangeBalances);
    this.balanceCacheExpiry.set(exchangeId, nowMs() + this.BALANCE_CACHE_TTL_MS);
  }

  /**
   * Get current daily P&L
   */
  getDailyPnl(): string {
    return this.dailyPnl.toString();
  }

  /**
   * Get current hourly P&L
   */
  getHourlyPnl(): string {
    return this.hourlyPnl.toString();
  }

  /**
   * Check if circuit breaker is active
   */
  isCircuitBreakerActive(): boolean {
    return this.circuitBreakerTripped;
  }

  /**
   * Get current number of active trades
   */
  getCurrentTrades(): number {
    return this.currentTrades;
  }

  private async getBalanceWithCache(
    exchangeId: ExchangeId,
    asset: string,
    getBalance: (exchangeId: ExchangeId, asset: string) => Promise<Balance>
  ): Promise<Balance> {
    const now = nowMs();
    const expiry = this.balanceCacheExpiry.get(exchangeId);

    if (expiry && now < expiry) {
      const cached = this.balanceCache.get(exchangeId)?.get(asset);
      if (cached) {
        return cached;
      }
    }

    // Fetch fresh balance
    const balance = await getBalance(exchangeId, asset);

    // Update cache
    let exchangeBalances = this.balanceCache.get(exchangeId);
    if (!exchangeBalances) {
      exchangeBalances = new Map();
      this.balanceCache.set(exchangeId, exchangeBalances);
    }
    exchangeBalances.set(asset, balance);
    this.balanceCacheExpiry.set(exchangeId, now + this.BALANCE_CACHE_TTL_MS);

    return balance;
  }

  private resetCountersIfNeeded(): void {
    const now = nowMs();
    const oneHour = 3600000;
    const oneDay = 86400000;

    if (now - this.lastHourReset > oneHour) {
      this.hourlyPnl = new Decimal(0);
      this.lastHourReset = now;
      this.logger.debug('Hourly P&L counter reset');
    }

    if (now - this.lastDayReset > oneDay) {
      this.dailyPnl = new Decimal(0);
      this.lastDayReset = now;
      this.logger.debug('Daily P&L counter reset');
    }
  }
}
