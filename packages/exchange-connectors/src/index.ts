// Base connector
export * from './base/index.js';

// Exchange-specific connectors
export * from './binance/index.js';
export * from './bybit/index.js';
export * from './hyperliquid/index.js';

// Factory function to create connectors
import type { ExchangeId } from '@cryptonz/core';
import { ExchangeConnector } from './base/connector.js';
import { BinanceConnector, type BinanceConfig } from './binance/connector.js';
import { BybitConnector, type BybitConfig } from './bybit/connector.js';
import { HyperliquidConnector, type HyperliquidConfig } from './hyperliquid/connector.js';

export type ExchangeConnectorConfig = BinanceConfig | BybitConfig | HyperliquidConfig;

/**
 * Create an exchange connector by ID
 */
export function createConnector(
  exchangeId: ExchangeId,
  config: ExchangeConnectorConfig
): ExchangeConnector {
  switch (exchangeId) {
    case 'binance':
      return new BinanceConnector(config as BinanceConfig);
    case 'bybit':
      return new BybitConnector(config as BybitConfig);
    case 'hyperliquid':
      return new HyperliquidConnector(config as HyperliquidConfig);
    default:
      throw new Error(`Unknown exchange: ${exchangeId}`);
  }
}

/**
 * Create all connectors from config
 */
export function createAllConnectors(configs: {
  binance?: BinanceConfig;
  bybit?: BybitConfig;
  hyperliquid?: HyperliquidConfig;
}): Map<ExchangeId, ExchangeConnector> {
  const connectors = new Map<ExchangeId, ExchangeConnector>();

  if (configs.binance) {
    connectors.set('binance', new BinanceConnector(configs.binance));
  }

  if (configs.bybit) {
    connectors.set('bybit', new BybitConnector(configs.bybit));
  }

  if (configs.hyperliquid) {
    connectors.set('hyperliquid', new HyperliquidConnector(configs.hyperliquid));
  }

  return connectors;
}
