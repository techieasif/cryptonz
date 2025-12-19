import { Decimal } from 'decimal.js';
import { EventEmitter } from 'eventemitter3';
import {
  type ExchangeId,
  type NewOrder,
  type OrderResult,
  createChildLogger,
  nowMs,
  toDecimal,
} from '@cryptonz/core';
import type { ExchangeConnector } from '@cryptonz/exchange-connectors';
import type { ArbitrageOpportunity } from '@cryptonz/opportunity-detector';
import type { RiskManager, TradeResult, RiskCheckResult } from '@cryptonz/risk-manager';

/**
 * Execution status for a trade
 */
export type ExecutionStatus =
  | 'pending'
  | 'executing'
  | 'success'
  | 'partial'
  | 'failed'
  | 'unwinding';

/**
 * Trade execution record
 */
export interface TradeExecution {
  id: string;
  opportunityId: string;
  symbol: string;
  buyExchange: ExchangeId;
  sellExchange: ExchangeId;
  quantity: string;
  buyOrder: OrderResult | null;
  sellOrder: OrderResult | null;
  status: ExecutionStatus;
  errorMessage?: string;
  startedAt: number;
  completedAt?: number;
}

/**
 * Execution engine events
 */
export interface ExecutionEngineEvents {
  tradeStarted: (trade: TradeExecution) => void;
  tradeCompleted: (trade: TradeExecution) => void;
  tradeFailed: (trade: TradeExecution, error: Error) => void;
  unwinding: (trade: TradeExecution) => void;
  unwindComplete: (trade: TradeExecution) => void;
}

/**
 * Execution engine configuration
 */
export interface ExecutionEngineConfig {
  orderType: 'limit' | 'market' | 'ioc';
  slippageToleranceBps: number;
  orderTimeoutMs: number;
  unwindOnPartialFill: boolean;
}

const DEFAULT_CONFIG: ExecutionEngineConfig = {
  orderType: 'limit',
  slippageToleranceBps: 5,
  orderTimeoutMs: 5000,
  unwindOnPartialFill: true,
};

/**
 * Executes arbitrage trades with atomic dual-leg execution
 */
export class ExecutionEngine extends EventEmitter<ExecutionEngineEvents> {
  private readonly logger = createChildLogger('execution-engine');
  private readonly config: ExecutionEngineConfig;
  private readonly connectors: Map<ExchangeId, ExchangeConnector>;
  private readonly riskManager: RiskManager;
  private tradeCounter = 0;
  private readonly activeTrades: Map<string, TradeExecution> = new Map();

  constructor(
    connectors: Map<ExchangeId, ExchangeConnector>,
    riskManager: RiskManager,
    config: Partial<ExecutionEngineConfig> = {}
  ) {
    super();
    this.connectors = connectors;
    this.riskManager = riskManager;
    this.config = { ...DEFAULT_CONFIG, ...config };

    this.logger.info({ config: this.config }, 'Execution engine initialized');
  }

  /**
   * Execute an arbitrage opportunity
   */
  async execute(
    opportunity: ArbitrageOpportunity,
    riskCheck: RiskCheckResult
  ): Promise<TradeExecution> {
    if (!riskCheck.approved || !riskCheck.adjustedQuantity) {
      throw new Error('Cannot execute unapproved opportunity');
    }

    const tradeId = this.generateTradeId();
    const quantity = riskCheck.adjustedQuantity;

    const trade: TradeExecution = {
      id: tradeId,
      opportunityId: opportunity.id,
      symbol: opportunity.symbol,
      buyExchange: opportunity.buyExchange,
      sellExchange: opportunity.sellExchange,
      quantity,
      buyOrder: null,
      sellOrder: null,
      status: 'pending',
      startedAt: nowMs(),
    };

    this.activeTrades.set(tradeId, trade);
    this.riskManager.tradeStarted();

    try {
      trade.status = 'executing';
      this.emit('tradeStarted', trade);

      this.logger.info(
        {
          tradeId,
          opportunityId: opportunity.id,
          buyExchange: opportunity.buyExchange,
          sellExchange: opportunity.sellExchange,
          quantity,
        },
        'Executing arbitrage trade'
      );

      // Execute both legs in parallel
      const [buyResult, sellResult] = await this.executeDualLeg(
        opportunity,
        quantity
      );

      trade.buyOrder = buyResult;
      trade.sellOrder = sellResult;

      // Analyze results
      const buyFilled = buyResult.status === 'filled';
      const sellFilled = sellResult.status === 'filled';

      if (buyFilled && sellFilled) {
        trade.status = 'success';
        trade.completedAt = nowMs();

        this.logger.info(
          {
            tradeId,
            buyFilled: buyResult.filledQuantity,
            sellFilled: sellResult.filledQuantity,
          },
          'Trade completed successfully'
        );
      } else if (buyFilled || sellFilled) {
        // Partial fill - one leg filled but not the other
        trade.status = 'partial';

        if (this.config.unwindOnPartialFill) {
          await this.unwindPartialFill(trade, buyFilled, sellFilled);
        }
      } else {
        // Both failed
        trade.status = 'failed';
        trade.errorMessage = 'Both legs failed to fill';
        trade.completedAt = nowMs();
      }

      this.emit('tradeCompleted', trade);

      // Record result with risk manager
      const tradeResult = this.buildTradeResult(trade, opportunity);
      this.riskManager.tradeCompleted(tradeResult);

      return trade;
    } catch (error) {
      const err = error instanceof Error ? error : new Error(String(error));
      trade.status = 'failed';
      trade.errorMessage = err.message;
      trade.completedAt = nowMs();

      this.logger.error({ tradeId, error: err.message }, 'Trade execution failed');
      this.emit('tradeFailed', trade, err);

      // Record failure with risk manager
      const tradeResult = this.buildTradeResult(trade, opportunity);
      this.riskManager.tradeCompleted(tradeResult);

      return trade;
    } finally {
      this.activeTrades.delete(tradeId);
    }
  }

  /**
   * Execute both legs of the trade in parallel
   */
  private async executeDualLeg(
    opportunity: ArbitrageOpportunity,
    quantity: string
  ): Promise<[OrderResult, OrderResult]> {
    const buyConnector = this.connectors.get(opportunity.buyExchange);
    const sellConnector = this.connectors.get(opportunity.sellExchange);

    if (!buyConnector || !sellConnector) {
      throw new Error(
        `Missing connector: buy=${opportunity.buyExchange}, sell=${opportunity.sellExchange}`
      );
    }

    // Calculate prices with slippage tolerance
    const slippage = toDecimal(this.config.slippageToleranceBps).div(10000);
    const buyPrice = toDecimal(opportunity.buyPrice).mul(
      new Decimal(1).plus(slippage)
    );
    const sellPrice = toDecimal(opportunity.sellPrice).mul(
      new Decimal(1).minus(slippage)
    );

    // Build orders
    const buyOrder: NewOrder = {
      symbol: opportunity.symbol,
      side: 'buy',
      type: this.config.orderType,
      price: buyPrice.toFixed(8),
      quantity,
      clientOrderId: `buy-${Date.now()}`,
    };

    const sellOrder: NewOrder = {
      symbol: opportunity.symbol,
      side: 'sell',
      type: this.config.orderType,
      price: sellPrice.toFixed(8),
      quantity,
      clientOrderId: `sell-${Date.now()}`,
    };

    this.logger.debug(
      { buyOrder, sellOrder },
      'Submitting orders to exchanges'
    );

    // Execute both orders in parallel
    const results = await Promise.allSettled([
      this.executeWithTimeout(buyConnector.placeOrder(buyOrder)),
      this.executeWithTimeout(sellConnector.placeOrder(sellOrder)),
    ]);

    // Process results
    const buyResult =
      results[0].status === 'fulfilled'
        ? results[0].value
        : this.buildFailedOrder(opportunity.buyExchange, buyOrder, results[0].reason);

    const sellResult =
      results[1].status === 'fulfilled'
        ? results[1].value
        : this.buildFailedOrder(opportunity.sellExchange, sellOrder, results[1].reason);

    return [buyResult, sellResult];
  }

  /**
   * Unwind a partial fill by closing the filled leg
   */
  private async unwindPartialFill(
    trade: TradeExecution,
    buyFilled: boolean,
    sellFilled: boolean
  ): Promise<void> {
    trade.status = 'unwinding';
    this.emit('unwinding', trade);

    this.logger.warn(
      {
        tradeId: trade.id,
        buyFilled,
        sellFilled,
      },
      'Unwinding partial fill'
    );

    try {
      if (buyFilled && trade.buyOrder) {
        // Buy filled, sell failed - need to sell what we bought
        const connector = this.connectors.get(trade.buyExchange);
        if (connector) {
          const unwindOrder: NewOrder = {
            symbol: trade.symbol,
            side: 'sell',
            type: 'market', // Use market order for immediate execution
            quantity: trade.buyOrder.filledQuantity,
            clientOrderId: `unwind-${Date.now()}`,
          };
          await connector.placeOrder(unwindOrder);
        }
      } else if (sellFilled && trade.sellOrder) {
        // Sell filled, buy failed - need to buy back what we sold
        const connector = this.connectors.get(trade.sellExchange);
        if (connector) {
          const unwindOrder: NewOrder = {
            symbol: trade.symbol,
            side: 'buy',
            type: 'market',
            quantity: trade.sellOrder.filledQuantity,
            clientOrderId: `unwind-${Date.now()}`,
          };
          await connector.placeOrder(unwindOrder);
        }
      }

      trade.completedAt = nowMs();
      this.emit('unwindComplete', trade);
      this.logger.info({ tradeId: trade.id }, 'Unwind completed');
    } catch (error) {
      const err = error instanceof Error ? error : new Error(String(error));
      trade.errorMessage = `Unwind failed: ${err.message}`;
      this.logger.error(
        { tradeId: trade.id, error: err.message },
        'Unwind failed'
      );
    }
  }

  /**
   * Execute with timeout
   */
  private async executeWithTimeout<T>(promise: Promise<T>): Promise<T> {
    return Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        setTimeout(
          () => reject(new Error('Order timeout')),
          this.config.orderTimeoutMs
        );
      }),
    ]);
  }

  /**
   * Build a failed order result
   */
  private buildFailedOrder(
    exchangeId: ExchangeId,
    order: NewOrder,
    _error: unknown
  ): OrderResult {
    return {
      exchangeId,
      orderId: '0',
      clientOrderId: order.clientOrderId,
      symbol: order.symbol,
      side: order.side,
      type: order.type === 'ioc' ? 'limit' : order.type,
      status: 'rejected',
      price: order.price ?? '0',
      avgPrice: '0',
      quantity: order.quantity,
      filledQuantity: '0',
      remainingQuantity: order.quantity,
      fee: '0',
      feeAsset: 'USDC',
      createdAt: nowMs(),
      updatedAt: nowMs(),
    };
  }

  /**
   * Build trade result for risk manager
   */
  private buildTradeResult(
    trade: TradeExecution,
    opportunity: ArbitrageOpportunity
  ): TradeResult {
    const buyFilled = toDecimal(trade.buyOrder?.filledQuantity ?? '0');
    const sellFilled = toDecimal(trade.sellOrder?.filledQuantity ?? '0');
    const buyAvgPrice = toDecimal(trade.buyOrder?.avgPrice ?? opportunity.buyPrice);
    const sellAvgPrice = toDecimal(trade.sellOrder?.avgPrice ?? opportunity.sellPrice);

    const buyValue = buyFilled.mul(buyAvgPrice);
    const sellValue = sellFilled.mul(sellAvgPrice);
    const grossPnl = sellValue.minus(buyValue);

    const buyFee = toDecimal(trade.buyOrder?.fee ?? '0');
    const sellFee = toDecimal(trade.sellOrder?.fee ?? '0');
    const totalFees = buyFee.plus(sellFee);

    const netPnl = grossPnl.minus(totalFees);

    return {
      opportunityId: opportunity.id,
      symbol: trade.symbol,
      buyExchange: trade.buyExchange,
      sellExchange: trade.sellExchange,
      quantity: trade.quantity,
      grossPnl: grossPnl.toFixed(8),
      fees: totalFees.toFixed(8),
      netPnl: netPnl.toFixed(8),
      success: trade.status === 'success',
      timestamp: trade.completedAt ?? nowMs(),
    };
  }

  /**
   * Get active trades
   */
  getActiveTrades(): TradeExecution[] {
    return Array.from(this.activeTrades.values());
  }

  private generateTradeId(): string {
    return `trade-${Date.now()}-${++this.tradeCounter}`;
  }
}
