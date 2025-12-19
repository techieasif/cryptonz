import { EventEmitter } from 'eventemitter3';
import {
  type ExchangeId,
  type Balance,
  createChildLogger,
} from '@cryptonz/core';
import {
  type ExchangeConnector,
  createAllConnectors,
} from '@cryptonz/exchange-connectors';
import { PriceAggregator } from '@cryptonz/price-feed';
import {
  OpportunityDetector,
  type ArbitrageOpportunity,
} from '@cryptonz/opportunity-detector';
import { RiskManager } from '@cryptonz/risk-manager';
import { ExecutionEngine, type TradeExecution } from '@cryptonz/execution-engine';
import type { AppConfig } from '@cryptonz/config';

/**
 * Orchestrator events
 */
export interface OrchestratorEvents {
  started: () => void;
  stopped: () => void;
  opportunityDetected: (opportunity: ArbitrageOpportunity) => void;
  tradeExecuted: (trade: TradeExecution) => void;
  error: (error: Error) => void;
}

/**
 * Main orchestrator that wires all components together
 */
export class Orchestrator extends EventEmitter<OrchestratorEvents> {
  private readonly logger = createChildLogger('orchestrator');
  private readonly config: AppConfig;

  // Components
  private connectors: Map<ExchangeId, ExchangeConnector> = new Map();
  private priceAggregator: PriceAggregator | null = null;
  private opportunityDetector: OpportunityDetector | null = null;
  private riskManager: RiskManager | null = null;
  private executionEngine: ExecutionEngine | null = null;

  // State
  private isRunning = false;
  private isProcessingOpportunity = false;

  constructor(config: AppConfig) {
    super();
    this.config = config;
  }

  /**
   * Start the arbitrage bot
   */
  async start(): Promise<void> {
    if (this.isRunning) {
      this.logger.warn('Orchestrator already running');
      return;
    }

    this.logger.info('Starting orchestrator');

    try {
      // Initialize components
      await this.initializeConnectors();
      this.initializePriceAggregator();
      this.initializeOpportunityDetector();
      this.initializeRiskManager();
      this.initializeExecutionEngine();

      // Connect to exchanges
      await this.connectToExchanges();

      // Subscribe to trading symbol
      await this.priceAggregator!.subscribe(this.config.trading.symbol);

      // Start price aggregator
      this.priceAggregator!.start();

      this.isRunning = true;
      this.emit('started');
      this.logger.info(
        { symbol: this.config.trading.symbol },
        'Orchestrator started successfully'
      );
    } catch (error) {
      const err = error instanceof Error ? error : new Error(String(error));
      this.logger.error({ error: err.message }, 'Failed to start orchestrator');
      await this.stop();
      throw err;
    }
  }

  /**
   * Stop the arbitrage bot
   */
  async stop(): Promise<void> {
    if (!this.isRunning) {
      return;
    }

    this.logger.info('Stopping orchestrator');
    this.isRunning = false;

    // Stop price aggregator
    this.priceAggregator?.stop();

    // Disconnect from exchanges
    for (const connector of this.connectors.values()) {
      try {
        await connector.disconnect();
      } catch (error) {
        this.logger.error({ error }, 'Error disconnecting connector');
      }
    }

    this.emit('stopped');
    this.logger.info('Orchestrator stopped');
  }

  /**
   * Check if the bot is running
   */
  getIsRunning(): boolean {
    return this.isRunning;
  }

  /**
   * Get current stats
   */
  getStats(): {
    isRunning: boolean;
    connectedExchanges: ExchangeId[];
    dailyPnl: string;
    hourlyPnl: string;
    circuitBreakerActive: boolean;
    activeTrades: number;
  } {
    return {
      isRunning: this.isRunning,
      connectedExchanges: this.priceAggregator?.getConnectedExchanges() ?? [],
      dailyPnl: this.riskManager?.getDailyPnl() ?? '0',
      hourlyPnl: this.riskManager?.getHourlyPnl() ?? '0',
      circuitBreakerActive: this.riskManager?.isCircuitBreakerActive() ?? false,
      activeTrades: this.executionEngine?.getActiveTrades().length ?? 0,
    };
  }

  private async initializeConnectors(): Promise<void> {
    this.logger.debug('Initializing exchange connectors');

    this.connectors = createAllConnectors({
      binance: {
        apiKey: this.config.exchanges.binance.apiKey,
        apiSecret: this.config.exchanges.binance.apiSecret,
        testnet: this.config.exchanges.binance.testnet,
      },
      bybit: {
        apiKey: this.config.exchanges.bybit.apiKey,
        apiSecret: this.config.exchanges.bybit.apiSecret,
        testnet: this.config.exchanges.bybit.testnet,
      },
      hyperliquid: {
        privateKey: this.config.exchanges.hyperliquid.privateKey,
        testnet: this.config.exchanges.hyperliquid.testnet,
      },
    });

    this.logger.info(
      { exchanges: Array.from(this.connectors.keys()) },
      'Connectors initialized'
    );
  }

  private initializePriceAggregator(): void {
    this.priceAggregator = new PriceAggregator({
      stalePriceThresholdMs: 5000,
      useRedis: false,
    });

    // Register all connectors
    for (const connector of this.connectors.values()) {
      this.priceAggregator.registerConnector(connector);
    }

    // Handle stale prices
    this.priceAggregator.on('stalePrice', (exchangeId, symbol, ageMs) => {
      this.logger.warn({ exchangeId, symbol, ageMs }, 'Stale price detected');
    });

    this.logger.debug('Price aggregator initialized');
  }

  private initializeOpportunityDetector(): void {
    this.opportunityDetector = new OpportunityDetector({
      minNetSpreadBps: this.config.trading.minSpreadBps,
      maxPriceAgeMs: 2000,
      minQuantityUsd: 100,
    });

    // Attach to price aggregator
    this.opportunityDetector.attach(this.priceAggregator!);

    // Handle opportunities
    this.opportunityDetector.on('opportunity', (opportunity) => {
      this.handleOpportunity(opportunity);
    });

    this.logger.debug('Opportunity detector initialized');
  }

  private initializeRiskManager(): void {
    this.riskManager = new RiskManager({
      maxPositionSizeUsd: this.config.risk.maxPositionSizeUsd,
      maxDailyLossUsd: this.config.risk.maxDailyLossUsd,
      maxHourlyLossUsd: this.config.risk.maxHourlyLossUsd,
      minBalancePerExchange: this.config.risk.minBalancePerExchange,
      maxConcurrentTrades: this.config.risk.maxConcurrentTrades,
    });

    // Handle risk events
    this.riskManager.on('circuitBreakerTripped', (reason) => {
      this.logger.error({ reason }, 'Circuit breaker tripped');
    });

    this.riskManager.on('circuitBreakerReset', () => {
      this.logger.info('Circuit breaker reset');
    });

    this.logger.debug('Risk manager initialized');
  }

  private initializeExecutionEngine(): void {
    this.executionEngine = new ExecutionEngine(this.connectors, this.riskManager!, {
      orderType: this.config.trading.orderType,
      slippageToleranceBps: this.config.trading.slippageToleranceBps,
      orderTimeoutMs: 5000,
      unwindOnPartialFill: this.config.trading.partialFillStrategy === 'unwind',
    });

    // Handle execution events
    this.executionEngine.on('tradeCompleted', (trade) => {
      this.emit('tradeExecuted', trade);
    });

    this.executionEngine.on('tradeFailed', (trade, error) => {
      this.logger.error(
        { tradeId: trade.id, error: error.message },
        'Trade failed'
      );
    });

    this.logger.debug('Execution engine initialized');
  }

  private async connectToExchanges(): Promise<void> {
    this.logger.info('Connecting to exchanges');

    const connectPromises = Array.from(this.connectors.entries()).map(
      async ([exchangeId, connector]) => {
        try {
          await connector.connect();
          this.logger.info({ exchangeId }, 'Connected to exchange');
        } catch (error) {
          this.logger.error({ exchangeId, error }, 'Failed to connect to exchange');
          throw error;
        }
      }
    );

    await Promise.all(connectPromises);
  }

  private async handleOpportunity(opportunity: ArbitrageOpportunity): Promise<void> {
    // Prevent concurrent opportunity processing
    if (this.isProcessingOpportunity) {
      this.logger.debug(
        { opportunityId: opportunity.id },
        'Skipping opportunity - already processing'
      );
      return;
    }

    this.isProcessingOpportunity = true;

    try {
      this.emit('opportunityDetected', opportunity);

      this.logger.info(
        {
          id: opportunity.id,
          buyExchange: opportunity.buyExchange,
          sellExchange: opportunity.sellExchange,
          netSpreadBps: opportunity.netSpreadBps.toFixed(2),
          estimatedProfit: opportunity.estimatedProfitUsd,
        },
        'Processing opportunity'
      );

      // Run risk checks
      const riskCheck = await this.riskManager!.checkOpportunity(
        opportunity,
        async (exchangeId: ExchangeId, asset: string): Promise<Balance> => {
          const connector = this.connectors.get(exchangeId);
          if (!connector) {
            throw new Error(`No connector for ${exchangeId}`);
          }
          return connector.getBalance(asset);
        }
      );

      if (!riskCheck.approved) {
        this.logger.debug(
          { opportunityId: opportunity.id, reason: riskCheck.reason },
          'Opportunity rejected by risk manager'
        );
        return;
      }

      // Execute the trade
      const trade = await this.executionEngine!.execute(opportunity, riskCheck);

      this.logger.info(
        {
          tradeId: trade.id,
          status: trade.status,
          buyFilled: trade.buyOrder?.filledQuantity ?? '0',
          sellFilled: trade.sellOrder?.filledQuantity ?? '0',
        },
        'Trade completed'
      );
    } catch (error) {
      const err = error instanceof Error ? error : new Error(String(error));
      this.logger.error(
        { opportunityId: opportunity.id, error: err.message },
        'Error handling opportunity'
      );
      this.emit('error', err);
    } finally {
      this.isProcessingOpportunity = false;
    }
  }
}
