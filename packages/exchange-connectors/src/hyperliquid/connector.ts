import WebSocket from 'ws';
import {
  type ExchangeId,
  type TickerUpdate,
  type Balance,
  type NewOrder,
  type OrderResult,
  type OrderSide,
  createChildLogger,
  nowMs,
  EXCHANGE_WS_ENDPOINTS,
  EXCHANGE_REST_ENDPOINTS,
} from '@cryptonz/core';
import { ExchangeConnector, type ConnectorConfig } from '../base/connector.js';
import type {
  HyperliquidL2Book,
  HyperliquidUserState,
  HyperliquidOrderRequest,
  HyperliquidOrderResponse,
  HyperliquidOpenOrder,
  HyperliquidMeta,
  HyperliquidWsMessage,
  HyperliquidAllMidsMessage,
} from './types.js';

export interface HyperliquidConfig extends ConnectorConfig {
  privateKey: string;
}

// Symbol mapping for Hyperliquid (they use just the base asset)
const SYMBOL_TO_COIN: Record<string, string> = {
  'ETH/USDC': 'ETH',
  'BTC/USDC': 'BTC',
  'SOL/USDC': 'SOL',
};

const COIN_TO_SYMBOL: Record<string, string> = {
  ETH: 'ETH/USDC',
  BTC: 'BTC/USDC',
  SOL: 'SOL/USDC',
};

/**
 * Hyperliquid exchange connector
 * Uses direct REST/WebSocket API calls
 */
export class HyperliquidConnector extends ExchangeConnector {
  readonly exchangeId: ExchangeId = 'hyperliquid';

  private ws: WebSocket | null = null;
  private readonly privateKey: string;
  private readonly restUrl: string;
  private readonly wsUrl: string;
  private meta: HyperliquidMeta | null = null;
  private coinToIndex: Map<string, number> = new Map();
  private pingInterval: NodeJS.Timeout | null = null;

  constructor(config: HyperliquidConfig) {
    super(config);
    this.privateKey = config.privateKey;
    this.logger = createChildLogger('hyperliquid');

    const endpoints = config.testnet
      ? { rest: EXCHANGE_REST_ENDPOINTS.hyperliquid.testnet, ws: EXCHANGE_WS_ENDPOINTS.hyperliquid.testnet }
      : { rest: EXCHANGE_REST_ENDPOINTS.hyperliquid.mainnet, ws: EXCHANGE_WS_ENDPOINTS.hyperliquid.mainnet };

    this.restUrl = endpoints.rest;
    this.wsUrl = endpoints.ws;
  }

  async connect(): Promise<void> {
    if (this.isConnected()) {
      this.logger.warn('Already connected to Hyperliquid');
      return;
    }

    this.setStatus('connecting');
    this.logger.info({ testnet: this.config.testnet }, 'Connecting to Hyperliquid');

    try {
      // Load metadata first
      await this.loadMeta();

      // Connect WebSocket
      await this.connectWebSocket();

      this.setStatus('connected');
      this.logger.info('Connected to Hyperliquid successfully');
    } catch (error) {
      this.setStatus('disconnected');
      this.logger.error({ error }, 'Failed to connect to Hyperliquid');
      throw error;
    }
  }

  private async loadMeta(): Promise<void> {
    const response = await fetch(`${this.restUrl}/info`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ type: 'meta' }),
    });

    if (!response.ok) {
      throw new Error(`Failed to load Hyperliquid meta: ${response.statusText}`);
    }

    this.meta = (await response.json()) as HyperliquidMeta;

    // Build coin to index map
    this.coinToIndex.clear();
    this.meta.universe.forEach((asset, index) => {
      this.coinToIndex.set(asset.name, index);
    });

    this.logger.debug({ assetCount: this.meta.universe.length }, 'Loaded Hyperliquid meta');
  }

  private async connectWebSocket(): Promise<void> {
    return new Promise((resolve, reject) => {
      this.ws = new WebSocket(this.wsUrl);

      const timeout = setTimeout(() => {
        reject(new Error('WebSocket connection timeout'));
      }, 10000);

      this.ws.on('open', () => {
        clearTimeout(timeout);
        this.logger.debug('Hyperliquid WebSocket connected');

        // Start ping interval
        this.pingInterval = setInterval(() => {
          if (this.ws?.readyState === WebSocket.OPEN) {
            this.ws.ping();
          }
        }, 30000);

        resolve();
      });

      this.ws.on('message', (data) => {
        this.handleWsMessage(data.toString());
      });

      this.ws.on('error', (error) => {
        clearTimeout(timeout);
        this.logger.error({ error }, 'Hyperliquid WebSocket error');
        this.emit('error', error);
      });

      this.ws.on('close', () => {
        this.logger.warn('Hyperliquid WebSocket closed');
        if (this.pingInterval) {
          clearInterval(this.pingInterval);
          this.pingInterval = null;
        }

        if (this.status !== 'disconnected') {
          this.handleDisconnect();
        }
      });
    });
  }

  private handleWsMessage(data: string): void {
    try {
      const message = JSON.parse(data) as HyperliquidWsMessage;

      if (message.channel === 'l2Book') {
        this.handleL2BookUpdate(message.data as HyperliquidL2Book);
      } else if (message.channel === 'allMids') {
        this.handleAllMidsUpdate(message.data as HyperliquidAllMidsMessage);
      }
    } catch (error) {
      this.logger.error({ error, data }, 'Failed to parse WebSocket message');
    }
  }

  private handleL2BookUpdate(book: HyperliquidL2Book): void {
    const symbol = COIN_TO_SYMBOL[book.coin];
    if (!symbol || !this.subscribedSymbols.has(symbol)) {
      return;
    }

    const [bids, asks] = book.levels;
    const bestBid = bids[0];
    const bestAsk = asks[0];

    if (!bestBid || !bestAsk) {
      return;
    }

    const update: TickerUpdate = {
      exchangeId: 'hyperliquid',
      symbol,
      bid: bestBid.px,
      bidSize: bestBid.sz,
      ask: bestAsk.px,
      askSize: bestAsk.sz,
      timestamp: book.time,
      localTimestamp: nowMs(),
    };

    this.updatePrice(symbol, update);
  }

  private handleAllMidsUpdate(data: HyperliquidAllMidsMessage): void {
    // AllMids gives mid prices for all coins
    // We convert to bid/ask by assuming a small spread
    for (const [coin, midPrice] of Object.entries(data.mids)) {
      const symbol = COIN_TO_SYMBOL[coin];
      if (!symbol || !this.subscribedSymbols.has(symbol)) {
        continue;
      }

      const mid = parseFloat(midPrice);
      // Assume 1bp spread for mid-to-bid/ask conversion
      const spread = mid * 0.0001;

      const update: TickerUpdate = {
        exchangeId: 'hyperliquid',
        symbol,
        bid: (mid - spread).toFixed(2),
        bidSize: '0', // AllMids doesn't include size
        ask: (mid + spread).toFixed(2),
        askSize: '0',
        timestamp: nowMs(),
        localTimestamp: nowMs(),
      };

      this.updatePrice(symbol, update);
    }
  }

  async disconnect(): Promise<void> {
    this.logger.info('Disconnecting from Hyperliquid');

    if (this.pingInterval) {
      clearInterval(this.pingInterval);
      this.pingInterval = null;
    }

    if (this.ws) {
      this.ws.close();
      this.ws = null;
    }

    this.subscribedSymbols.clear();
    this.prices.clear();
    this.setStatus('disconnected');

    this.logger.info('Disconnected from Hyperliquid');
  }

  async subscribeTicker(symbol: string): Promise<void> {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
      throw new Error('Not connected to Hyperliquid');
    }

    if (this.subscribedSymbols.has(symbol)) {
      this.logger.debug({ symbol }, 'Already subscribed to ticker');
      return;
    }

    const coin = SYMBOL_TO_COIN[symbol];
    if (!coin) {
      throw new Error(`Unknown symbol: ${symbol}`);
    }

    this.logger.info({ symbol, coin }, 'Subscribing to Hyperliquid ticker');
    this.subscribedSymbols.add(symbol);

    // Subscribe to L2 book updates
    this.ws.send(
      JSON.stringify({
        method: 'subscribe',
        subscription: { type: 'l2Book', coin },
      })
    );

    // Also subscribe to allMids for backup
    this.ws.send(
      JSON.stringify({
        method: 'subscribe',
        subscription: { type: 'allMids' },
      })
    );
  }

  async unsubscribeTicker(symbol: string): Promise<void> {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
      return;
    }

    const coin = SYMBOL_TO_COIN[symbol];
    if (!coin) {
      return;
    }

    this.ws.send(
      JSON.stringify({
        method: 'unsubscribe',
        subscription: { type: 'l2Book', coin },
      })
    );

    this.subscribedSymbols.delete(symbol);
    this.prices.delete(symbol);
    this.logger.info({ symbol }, 'Unsubscribed from Hyperliquid ticker');
  }

  async getBalance(asset: string): Promise<Balance> {
    const userState = await this.fetchUserState();

    // For USDC (the quote currency)
    if (asset === 'USDC') {
      return {
        asset: 'USDC',
        free: userState.withdrawable,
        locked: '0', // Would need to calculate from margin used
        total: userState.crossMarginSummary.accountValue,
      };
    }

    // For other assets, look in positions
    const position = userState.assetPositions.find(
      (p) => p.position.coin === asset
    );

    if (!position) {
      return {
        asset,
        free: '0',
        locked: '0',
        total: '0',
      };
    }

    return {
      asset,
      free: position.position.szi,
      locked: '0',
      total: position.position.szi,
    };
  }

  async getBalances(): Promise<Balance[]> {
    const userState = await this.fetchUserState();

    const balances: Balance[] = [
      {
        asset: 'USDC',
        free: userState.withdrawable,
        locked: userState.crossMarginSummary.totalMarginUsed,
        total: userState.crossMarginSummary.accountValue,
      },
    ];

    // Add positions as balances
    for (const pos of userState.assetPositions) {
      const szi = parseFloat(pos.position.szi);
      if (szi !== 0) {
        balances.push({
          asset: pos.position.coin,
          free: pos.position.szi,
          locked: '0',
          total: pos.position.szi,
        });
      }
    }

    return balances;
  }

  private async fetchUserState(): Promise<HyperliquidUserState> {
    const address = this.getAddress();

    const response = await fetch(`${this.restUrl}/info`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        type: 'clearinghouseState',
        user: address,
      }),
    });

    if (!response.ok) {
      throw new Error(`Failed to fetch user state: ${response.statusText}`);
    }

    return (await response.json()) as HyperliquidUserState;
  }

  async placeOrder(order: NewOrder): Promise<OrderResult> {
    const coin = SYMBOL_TO_COIN[order.symbol];
    if (!coin) {
      throw new Error(`Unknown symbol: ${order.symbol}`);
    }

    const assetIndex = this.coinToIndex.get(coin);
    if (assetIndex === undefined) {
      throw new Error(`Asset not found in meta: ${coin}`);
    }

    this.logger.info(
      { symbol: order.symbol, side: order.side, type: order.type, quantity: order.quantity },
      'Placing order on Hyperliquid'
    );

    const orderRequest: HyperliquidOrderRequest = {
      a: assetIndex,
      b: order.side === 'buy',
      p: order.price ?? '0',
      s: order.quantity,
      r: false, // not reduce only
      t: {
        limit: {
          tif: order.type === 'ioc' ? 'Ioc' : 'Gtc',
        },
      },
    };

    if (order.clientOrderId) {
      orderRequest.c = order.clientOrderId;
    }

    // Note: Actual signing and order placement would require
    // implementing the EIP-712 signing logic for Hyperliquid
    // This is a simplified placeholder
    const result = await this.executeOrder(orderRequest);

    return this.mapOrderResponse(result, order);
  }

  private async executeOrder(_orderRequest: HyperliquidOrderRequest): Promise<HyperliquidOrderResponse> {
    // TODO: Implement actual order signing using EIP-712
    // This requires the viem or ethers library for signing
    throw new Error('Order execution not yet implemented - requires EIP-712 signing');
  }

  async cancelOrder(_orderId: string, _symbol?: string): Promise<void> {
    // TODO: Implement order cancellation
    throw new Error('Order cancellation not yet implemented');
  }

  async getOrderStatus(orderId: string, _symbol?: string): Promise<OrderResult> {
    const address = this.getAddress();

    const response = await fetch(`${this.restUrl}/info`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        type: 'openOrders',
        user: address,
      }),
    });

    if (!response.ok) {
      throw new Error(`Failed to fetch order status: ${response.statusText}`);
    }

    const orders = (await response.json()) as HyperliquidOpenOrder[];
    const order = orders.find((o) => String(o.oid) === orderId);

    if (!order) {
      throw new Error(`Order not found: ${orderId}`);
    }

    return this.mapOpenOrder(order);
  }

  private mapOrderResponse(response: HyperliquidOrderResponse, originalOrder: NewOrder): OrderResult {
    const status = response.response?.data.statuses[0];

    if (status?.error) {
      return {
        exchangeId: 'hyperliquid',
        orderId: '0',
        symbol: originalOrder.symbol,
        side: originalOrder.side,
        type: originalOrder.type === 'ioc' ? 'limit' : originalOrder.type,
        status: 'rejected',
        price: originalOrder.price ?? '0',
        avgPrice: '0',
        quantity: originalOrder.quantity,
        filledQuantity: '0',
        remainingQuantity: originalOrder.quantity,
        fee: '0',
        feeAsset: 'USDC',
        createdAt: nowMs(),
        updatedAt: nowMs(),
      };
    }

    const filled = status?.filled;
    const resting = status?.resting;

    return {
      exchangeId: 'hyperliquid',
      orderId: String(filled?.oid ?? resting?.oid ?? 0),
      clientOrderId: originalOrder.clientOrderId,
      symbol: originalOrder.symbol,
      side: originalOrder.side,
      type: originalOrder.type === 'ioc' ? 'limit' : originalOrder.type,
      status: filled ? 'filled' : 'open',
      price: originalOrder.price ?? '0',
      avgPrice: filled?.avgPx ?? originalOrder.price ?? '0',
      quantity: originalOrder.quantity,
      filledQuantity: filled?.totalSz ?? '0',
      remainingQuantity: filled ? '0' : originalOrder.quantity,
      fee: '0', // Hyperliquid fees are separate
      feeAsset: 'USDC',
      createdAt: nowMs(),
      updatedAt: nowMs(),
    };
  }

  private mapOpenOrder(order: HyperliquidOpenOrder): OrderResult {
    const symbol = COIN_TO_SYMBOL[order.coin] ?? order.coin;
    const side: OrderSide = order.side === 'B' ? 'buy' : 'sell';

    return {
      exchangeId: 'hyperliquid',
      orderId: String(order.oid),
      clientOrderId: order.cloid,
      symbol,
      side,
      type: 'limit',
      status: 'open',
      price: order.limitPx,
      avgPrice: order.limitPx,
      quantity: order.sz,
      filledQuantity: '0',
      remainingQuantity: order.sz,
      fee: '0',
      feeAsset: 'USDC',
      createdAt: order.timestamp,
      updatedAt: order.timestamp,
    };
  }

  private getAddress(): string {
    // Derive address from private key
    // In production, use ethers or viem
    // For now, return a placeholder
    if (!this.privateKey.startsWith('0x')) {
      throw new Error('Invalid private key format');
    }

    // This would use ethers.Wallet or viem to derive the address
    // Placeholder: return first 42 chars as mock address
    return '0x' + this.privateKey.slice(2, 42);
  }
}
