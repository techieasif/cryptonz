/**
 * Hyperliquid API types
 */

export interface HyperliquidL2Book {
  coin: string;
  levels: [HyperliquidLevel[], HyperliquidLevel[]]; // [bids, asks]
  time: number;
}

export interface HyperliquidLevel {
  px: string; // price
  sz: string; // size
  n: number; // number of orders
}

export interface HyperliquidUserState {
  assetPositions: HyperliquidPosition[];
  crossMarginSummary: {
    accountValue: string;
    totalMarginUsed: string;
    totalNtlPos: string;
    totalRawUsd: string;
  };
  marginSummary: {
    accountValue: string;
    totalMarginUsed: string;
    totalNtlPos: string;
    totalRawUsd: string;
  };
  withdrawable: string;
}

export interface HyperliquidPosition {
  position: {
    coin: string;
    cumFunding: {
      allTime: string;
      sinceChange: string;
      sinceOpen: string;
    };
    entryPx: string | null;
    leverage: {
      rawUsd: string;
      type: string;
      value: number;
    };
    liquidationPx: string | null;
    marginUsed: string;
    maxLeverage: number;
    positionValue: string;
    returnOnEquity: string;
    szi: string;
    unrealizedPnl: string;
  };
  type: string;
}

export interface HyperliquidOrderRequest {
  a: number; // asset index
  b: boolean; // is buy
  p: string; // price
  s: string; // size
  r: boolean; // reduce only
  t: {
    limit: {
      tif: 'Gtc' | 'Ioc' | 'Alo';
    };
  };
  c?: string; // client order id
}

export interface HyperliquidOrderResponse {
  status: 'ok' | 'err';
  response?: {
    type: 'order';
    data: {
      statuses: Array<{
        filled?: {
          totalSz: string;
          avgPx: string;
          oid: number;
        };
        resting?: {
          oid: number;
        };
        error?: string;
      }>;
    };
  };
  error?: string;
}

export interface HyperliquidOpenOrder {
  coin: string;
  limitPx: string;
  oid: number;
  side: 'A' | 'B'; // Ask or Bid
  sz: string;
  timestamp: number;
  cloid?: string;
}

export interface HyperliquidMeta {
  universe: Array<{
    name: string;
    szDecimals: number;
    maxLeverage: number;
    onlyIsolated: boolean;
  }>;
}

export interface HyperliquidWsMessage {
  channel: string;
  data: unknown;
}

export interface HyperliquidAllMidsMessage {
  mids: Record<string, string>;
}
