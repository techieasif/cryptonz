import ccxt, { type Exchange, type Order } from 'ccxt';
import {
  type ExchangeId,
  type TickerUpdate,
  type Balance,
  type NewOrder,
  type OrderResult,
  type OrderStatus,
  createChildLogger,
  nowMs,
  toExchangeSymbol,
} from '@cryptonz/core';
import { ExchangeConnector, type ConnectorConfig } from '../base/connector.js';

export interface BinanceConfig extends ConnectorConfig {
  apiKey: string;
  apiSecret: string;
}

/**
 * Binance exchange connector using CCXT
 */
export class BinanceConnector extends ExchangeConnector {
  readonly exchangeId: ExchangeId = 'binance';

  private exchange: Exchange | null = null;
  private tickerWatchers: Map<string, AbortController> = new Map();
  private readonly apiKey: string;
  private readonly apiSecret: string;

  constructor(config: BinanceConfig) {
    super(config);
    this.apiKey = config.apiKey;
    this.apiSecret = config.apiSecret;
    this.logger = createChildLogger('binance');
  }

  async connect(): Promise<void> {
    if (this.isConnected()) {
      this.logger.warn('Already connected to Binance');
      return;
    }

    this.setStatus('connecting');
    this.logger.info({ testnet: this.config.testnet }, 'Connecting to Binance');

    try {
      this.exchange = new ccxt.binance({
        apiKey: this.apiKey,
        secret: this.apiSecret,
        enableRateLimit: true,
        options: {
          defaultType: 'spot',
          adjustForTimeDifference: true,
        },
      });

      // Set sandbox mode for testnet
      if (this.config.testnet) {
        this.exchange.setSandboxMode(true);
      }

      // Load markets to validate connection
      await this.exchange.loadMarkets();

      this.setStatus('connected');
      this.logger.info('Connected to Binance successfully');
    } catch (error) {
      this.setStatus('disconnected');
      this.logger.error({ error }, 'Failed to connect to Binance');
      throw error;
    }
  }

  async disconnect(): Promise<void> {
    this.logger.info('Disconnecting from Binance');

    // Stop all ticker watchers
    for (const [, controller] of this.tickerWatchers) {
      controller.abort();
    }
    this.tickerWatchers.clear();

    this.subscribedSymbols.clear();
    this.prices.clear();
    this.exchange = null;
    this.setStatus('disconnected');

    this.logger.info('Disconnected from Binance');
  }

  async subscribeTicker(symbol: string): Promise<void> {
    if (!this.exchange) {
      throw new Error('Not connected to Binance');
    }

    if (this.subscribedSymbols.has(symbol)) {
      this.logger.debug({ symbol }, 'Already subscribed to ticker');
      return;
    }

    const exchangeSymbol = toExchangeSymbol('binance', symbol);
    if (!exchangeSymbol) {
      throw new Error(`Unknown symbol: ${symbol}`);
    }

    this.logger.info({ symbol, exchangeSymbol }, 'Subscribing to Binance ticker');
    this.subscribedSymbols.add(symbol);

    // Start watching ticker in background
    const controller = new AbortController();
    this.tickerWatchers.set(symbol, controller);

    this.watchTickerLoop(symbol, exchangeSymbol, controller.signal);
  }

  async unsubscribeTicker(symbol: string): Promise<void> {
    const controller = this.tickerWatchers.get(symbol);
    if (controller) {
      controller.abort();
      this.tickerWatchers.delete(symbol);
    }
    this.subscribedSymbols.delete(symbol);
    this.prices.delete(symbol);
    this.logger.info({ symbol }, 'Unsubscribed from Binance ticker');
  }

  private async watchTickerLoop(
    unifiedSymbol: string,
    exchangeSymbol: string,
    signal: AbortSignal
  ): Promise<void> {
    while (!signal.aborted && this.exchange) {
      try {
        const ticker = await this.exchange.fetchTicker(exchangeSymbol);

        if (signal.aborted) break;

        const update: TickerUpdate = {
          exchangeId: 'binance',
          symbol: unifiedSymbol,
          bid: String(ticker.bid ?? '0'),
          bidSize: String(ticker.bidVolume ?? '0'),
          ask: String(ticker.ask ?? '0'),
          askSize: String(ticker.askVolume ?? '0'),
          timestamp: ticker.timestamp ?? nowMs(),
          localTimestamp: nowMs(),
        };

        this.updatePrice(unifiedSymbol, update);

        // Poll interval (will be replaced with WebSocket in production)
        await new Promise((resolve) => setTimeout(resolve, 100));
      } catch (error) {
        if (signal.aborted) break;

        this.logger.error({ error, symbol: unifiedSymbol }, 'Error fetching ticker');

        // Wait before retrying
        await new Promise((resolve) => setTimeout(resolve, 1000));
      }
    }
  }

  async getBalance(asset: string): Promise<Balance> {
    if (!this.exchange) {
      throw new Error('Not connected to Binance');
    }

    const balances = await this.exchange.fetchBalance();
    const balance = balances[asset];

    if (!balance) {
      return {
        asset,
        free: '0',
        locked: '0',
        total: '0',
      };
    }

    return {
      asset,
      free: String(balance.free ?? 0),
      locked: String(balance.used ?? 0),
      total: String(balance.total ?? 0),
    };
  }

  async getBalances(): Promise<Balance[]> {
    if (!this.exchange) {
      throw new Error('Not connected to Binance');
    }

    const balances = await this.exchange.fetchBalance();
    const result: Balance[] = [];

    for (const [asset, balance] of Object.entries(balances)) {
      if (typeof balance === 'object' && balance && 'total' in balance) {
        const total = Number(balance.total);
        if (total > 0) {
          result.push({
            asset,
            free: String(balance.free ?? 0),
            locked: String(balance.used ?? 0),
            total: String(balance.total ?? 0),
          });
        }
      }
    }

    return result;
  }

  async placeOrder(order: NewOrder): Promise<OrderResult> {
    if (!this.exchange) {
      throw new Error('Not connected to Binance');
    }

    const exchangeSymbol = toExchangeSymbol('binance', order.symbol);
    if (!exchangeSymbol) {
      throw new Error(`Unknown symbol: ${order.symbol}`);
    }

    this.logger.info(
      { symbol: order.symbol, side: order.side, type: order.type, quantity: order.quantity },
      'Placing order on Binance'
    );

    try {
      const ccxtOrder = await this.exchange.createOrder(
        exchangeSymbol,
        order.type === 'ioc' ? 'limit' : order.type,
        order.side,
        parseFloat(order.quantity),
        order.price ? parseFloat(order.price) : undefined,
        {
          timeInForce: order.type === 'ioc' ? 'IOC' : order.timeInForce ?? 'GTC',
          clientOrderId: order.clientOrderId,
        }
      );

      return this.mapOrderResult(ccxtOrder, order.symbol);
    } catch (error) {
      this.logger.error({ error, order }, 'Failed to place order on Binance');
      throw error;
    }
  }

  async cancelOrder(orderId: string, symbol?: string): Promise<void> {
    if (!this.exchange) {
      throw new Error('Not connected to Binance');
    }

    if (!symbol) {
      throw new Error('Symbol is required for Binance order cancellation');
    }

    const exchangeSymbol = toExchangeSymbol('binance', symbol);
    if (!exchangeSymbol) {
      throw new Error(`Unknown symbol: ${symbol}`);
    }

    this.logger.info({ orderId, symbol }, 'Cancelling order on Binance');

    await this.exchange.cancelOrder(orderId, exchangeSymbol);
  }

  async getOrderStatus(orderId: string, symbol?: string): Promise<OrderResult> {
    if (!this.exchange) {
      throw new Error('Not connected to Binance');
    }

    if (!symbol) {
      throw new Error('Symbol is required for Binance order status');
    }

    const exchangeSymbol = toExchangeSymbol('binance', symbol);
    if (!exchangeSymbol) {
      throw new Error(`Unknown symbol: ${symbol}`);
    }

    const order = await this.exchange.fetchOrder(orderId, exchangeSymbol);
    return this.mapOrderResult(order, symbol);
  }

  private mapOrderResult(ccxtOrder: Order, unifiedSymbol: string): OrderResult {
    return {
      exchangeId: 'binance',
      orderId: String(ccxtOrder.id),
      clientOrderId: ccxtOrder.clientOrderId ?? undefined,
      symbol: unifiedSymbol,
      side: ccxtOrder.side as 'buy' | 'sell',
      type: ccxtOrder.type as 'limit' | 'market',
      status: this.mapOrderStatus(ccxtOrder.status),
      price: String(ccxtOrder.price ?? 0),
      avgPrice: String(ccxtOrder.average ?? ccxtOrder.price ?? 0),
      quantity: String(ccxtOrder.amount ?? 0),
      filledQuantity: String(ccxtOrder.filled ?? 0),
      remainingQuantity: String(ccxtOrder.remaining ?? 0),
      fee: String(ccxtOrder.fee?.cost ?? 0),
      feeAsset: ccxtOrder.fee?.currency ?? 'USDC',
      createdAt: ccxtOrder.timestamp ?? nowMs(),
      updatedAt: ccxtOrder.lastTradeTimestamp ?? nowMs(),
    };
  }

  private mapOrderStatus(ccxtStatus: string | undefined): OrderStatus {
    switch (ccxtStatus) {
      case 'open':
        return 'open';
      case 'closed':
        return 'filled';
      case 'canceled':
        return 'cancelled';
      case 'expired':
        return 'expired';
      case 'rejected':
        return 'rejected';
      default:
        return 'pending';
    }
  }
}
