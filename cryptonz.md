# Cryptonz - Crypto Arbitrage Bot

## System Design Document

### Overview

Cryptonz is a TypeScript-based spatial arbitrage bot designed to exploit price discrepancies across multiple cryptocurrency exchanges. The system monitors real-time prices on Binance, Bybit, and Hyperliquid, detects profitable arbitrage opportunities, and executes atomic dual-leg trades with comprehensive risk management.

---

## Architecture

### High-Level System Diagram

```
┌─────────────────────────────────────────────────────────────────────────────┐
│                              CRYPTONZ ARBITRAGE BOT                         │
├─────────────────────────────────────────────────────────────────────────────┤
│                                                                             │
│  ┌─────────────┐  ┌─────────────┐  ┌─────────────┐                         │
│  │   Binance   │  │    Bybit    │  │ Hyperliquid │                         │
│  │  Connector  │  │  Connector  │  │  Connector  │                         │
│  └──────┬──────┘  └──────┬──────┘  └──────┬──────┘                         │
│         │                │                │                                 │
│         │    WebSocket Price Feeds        │                                 │
│         └────────────────┼────────────────┘                                 │
│                          ▼                                                  │
│              ┌───────────────────────┐                                      │
│              │   Price Aggregator    │                                      │
│              │  • Best Bid/Ask       │                                      │
│              │  • Stale Detection    │                                      │
│              └───────────┬───────────┘                                      │
│                          │                                                  │
│                          ▼                                                  │
│              ┌───────────────────────┐                                      │
│              │ Opportunity Detector  │                                      │
│              │  • Spread Calculation │                                      │
│              │  • Fee Adjustment     │                                      │
│              │  • Min Threshold: 15bp│                                      │
│              └───────────┬───────────┘                                      │
│                          │                                                  │
│                          ▼                                                  │
│              ┌───────────────────────┐                                      │
│              │    Risk Manager       │                                      │
│              │  • Position Limits    │                                      │
│              │  • Loss Limits        │                                      │
│              │  • Circuit Breaker    │                                      │
│              └───────────┬───────────┘                                      │
│                          │                                                  │
│                          ▼                                                  │
│              ┌───────────────────────┐                                      │
│              │   Execution Engine    │                                      │
│              │  • Dual-Leg Orders    │                                      │
│              │  • Partial Fill Unwind│                                      │
│              └───────────────────────┘                                      │
│                                                                             │
└─────────────────────────────────────────────────────────────────────────────┘
```

---

## Data Flow

### 1. Price Collection Flow

```
Exchange WebSocket ──► Connector ──► Price Aggregator ──► Opportunity Detector
     │                    │               │                      │
     │                    │               │                      │
     ▼                    ▼               ▼                      ▼
  Raw Ticks         TickerUpdate    AggregatedPrice      ArbitrageOpportunity
  (bid/ask)         (normalized)    (best bid/ask        (spread, quantity,
                                     per exchange)        profit estimate)
```

### 2. Trade Execution Flow

```
┌──────────────────┐
│    Opportunity   │
│     Detected     │
└────────┬─────────┘
         │
         ▼
┌──────────────────┐     ┌──────────────────┐
│   Risk Check     │────►│    REJECTED      │
│  • Balance OK?   │ NO  │  (log reason)    │
│  • Limits OK?    │     └──────────────────┘
│  • Circuit OK?   │
└────────┬─────────┘
         │ YES
         ▼
┌──────────────────┐
│  Adjust Quantity │
│  (position size, │
│   balance limits)│
└────────┬─────────┘
         │
         ▼
┌──────────────────────────────────────────┐
│          PARALLEL ORDER SUBMISSION        │
│  ┌─────────────┐      ┌─────────────┐    │
│  │  BUY ORDER  │      │ SELL ORDER  │    │
│  │ (Exchange A)│      │ (Exchange B)│    │
│  └──────┬──────┘      └──────┬──────┘    │
└─────────┼────────────────────┼───────────┘
          │                    │
          ▼                    ▼
┌──────────────────────────────────────────┐
│              RESULT ANALYSIS              │
│                                          │
│  Both Filled ──────► SUCCESS             │
│  One Filled ───────► PARTIAL ──► UNWIND  │
│  Both Failed ──────► FAILED              │
└──────────────────────────────────────────┘
```

### 3. Event Flow

```
Orchestrator
    │
    ├──► started / stopped
    │
    ├──► opportunityDetected
    │         │
    │         └──► RiskManager.checkOpportunity()
    │                    │
    │                    ├──► riskCheckFailed
    │                    └──► APPROVED
    │                              │
    │                              └──► ExecutionEngine.execute()
    │                                         │
    │                                         ├──► tradeStarted
    │                                         ├──► tradeCompleted
    │                                         ├──► tradeFailed
    │                                         └──► unwinding / unwindComplete
    │
    └──► error
```

---

## Package Structure

```
cryptonz/
├── packages/
│   ├── core/                    # Shared foundation
│   │   ├── types/               # TypeScript interfaces
│   │   │   ├── exchange.ts      # ExchangeId, ConnectionStatus
│   │   │   ├── ticker.ts        # TickerUpdate, BestBidAsk
│   │   │   ├── order.ts         # NewOrder, OrderResult, OrderStatus
│   │   │   └── balance.ts       # Balance type
│   │   ├── constants/           # Exchange endpoints, reconnect config
│   │   └── utils/               # Logger, decimal, time, retry helpers
│   │
│   ├── config/                  # Configuration management
│   │   ├── schema.ts            # Zod validation schemas
│   │   └── loader.ts            # .env loading and validation
│   │
│   ├── exchange-connectors/     # Exchange adapters
│   │   ├── base/                # Abstract ExchangeConnector class
│   │   ├── binance/             # Binance via CCXT
│   │   ├── bybit/               # Bybit via CCXT
│   │   └── hyperliquid/         # Hyperliquid direct WebSocket/REST
│   │
│   ├── price-feed/              # Price aggregation
│   │   └── aggregator.ts        # PriceAggregator class
│   │
│   ├── opportunity-detector/    # Arbitrage detection
│   │   └── detector.ts          # OpportunityDetector class
│   │
│   ├── risk-manager/            # Risk controls
│   │   └── risk-manager.ts      # RiskManager class
│   │
│   └── execution-engine/        # Trade execution
│       └── engine.ts            # ExecutionEngine class
│
├── apps/
│   └── bot/                     # Main application
│       ├── orchestrator.ts      # Wires all components
│       └── index.ts             # Entry point
│
├── docker-compose.yml           # Redis + PostgreSQL
└── init.sql                     # Database schema
```

---

## Features

### Exchange Connectivity

| Feature | Description |
|---------|-------------|
| Multi-Exchange Support | Binance, Bybit, Hyperliquid |
| WebSocket Streaming | Real-time price updates |
| Auto-Reconnection | Exponential backoff on disconnect |
| Testnet Support | Safe development environment |

### Price Aggregation

| Feature | Description |
|---------|-------------|
| Best Bid/Ask Tracking | Identifies best prices across exchanges |
| Stale Price Detection | Flags prices older than 5 seconds |
| Redis Pub/Sub (optional) | Distributed price sharing |

### Opportunity Detection

| Feature | Description |
|---------|-------------|
| Spread Calculation | Gross and net spread in basis points |
| Fee-Aware Filtering | Subtracts taker fees from spread |
| Minimum Threshold | Configurable (default: 15 bps) |
| Quantity Sizing | Limited by order book depth |

### Risk Management

| Feature | Default | Description |
|---------|---------|-------------|
| Max Position Size | $10,000 | Per-trade USD limit |
| Max Daily Loss | $500 | Daily drawdown limit |
| Max Hourly Loss | $100 | Hourly drawdown limit |
| Min Balance | $1,000 | Per-exchange reserve |
| Max Concurrent Trades | 1 | Prevent overexposure |
| Circuit Breaker | 3 failures | Auto-halt on errors |

### Execution

| Feature | Description |
|---------|-------------|
| Parallel Execution | Both legs submitted simultaneously |
| Order Types | Limit (default), Market, IOC |
| Slippage Tolerance | 5 bps default |
| Partial Fill Handling | Auto-unwind at market price |
| Order Timeout | 5 second default |

---

## Configuration

### Environment Variables

```bash
# Exchange Credentials
BINANCE_API_KEY=your_binance_api_key
BINANCE_API_SECRET=your_binance_api_secret
BINANCE_TESTNET=true

BYBIT_API_KEY=your_bybit_api_key
BYBIT_API_SECRET=your_bybit_api_secret
BYBIT_TESTNET=true

HYPERLIQUID_PRIVATE_KEY=0x...64_hex_chars
HYPERLIQUID_TESTNET=true

# Trading
TRADING_SYMBOL=ETH/USDC
MIN_SPREAD_BPS=15
ORDER_TYPE=limit
SLIPPAGE_TOLERANCE_BPS=5
PARTIAL_FILL_STRATEGY=unwind

# Risk
MAX_POSITION_SIZE_USD=10000
MAX_DAILY_LOSS_USD=500
MAX_HOURLY_LOSS_USD=100
MIN_BALANCE_PER_EXCHANGE=1000
MAX_CONCURRENT_TRADES=1

# Infrastructure
REDIS_URL=redis://localhost:6379
POSTGRES_URL=postgres://cryptonz:cryptonz@localhost:5432/cryptonz

# Logging
LOG_LEVEL=info
LOG_PRETTY=true
NODE_ENV=development
```

---

## Database Schema

### Tables

| Table | Purpose |
|-------|---------|
| `trades` | Complete arbitrage trade records |
| `orders` | Individual order records |
| `pnl_daily` | Daily P&L aggregation |
| `opportunities` | Detected opportunities log |
| `circuit_breaker_events` | Circuit breaker history |

### Key Fields (trades)

```sql
- id UUID
- opportunity_id VARCHAR(64)
- symbol VARCHAR(20)
- buy_exchange, sell_exchange VARCHAR(20)
- buy_price, sell_price DECIMAL(18,8)
- gross_pnl, total_fees, net_pnl DECIMAL(18,8)
- expected_spread_bps, actual_spread_bps DECIMAL(10,4)
- execution_time_ms INTEGER
- status VARCHAR(20)
- created_at, completed_at TIMESTAMPTZ
```

---

## Performance Considerations

### Latency Optimization

1. **WebSocket over REST** - Real-time price feeds avoid polling delays
2. **Parallel Order Submission** - Both legs execute simultaneously
3. **In-Memory Price Cache** - No database lookups for current prices
4. **Balance Caching** - 10-second TTL reduces API calls

### Reliability

1. **Circuit Breaker** - Prevents cascade failures
2. **Graceful Shutdown** - SIGTERM/SIGINT handling
3. **Reconnection Logic** - Exponential backoff with max attempts
4. **Stale Price Detection** - Prevents trading on old data

---

## Monitoring

### Planned Prometheus Metrics

| Metric | Type | Description |
|--------|------|-------------|
| `price_update_latency_ms` | Histogram | Per-exchange feed latency |
| `opportunities_detected_total` | Counter | By exchange pair |
| `current_spread_bps` | Gauge | Live spread monitoring |
| `execution_latency_ms` | Histogram | Trade execution time |
| `trades_executed_total` | Counter | By status |
| `realized_pnl_usd` | Gauge | Cumulative P&L |
| `circuit_breaker_status` | Gauge | 0/1 indicator |

---

## Security

### Credential Management

- API keys loaded from environment variables
- Never logged or exposed in errors
- Support for GCP Secret Manager (production)

### Trading Safety

- Testnet-first development
- Position size limits
- Loss limits (hourly/daily)
- Circuit breaker auto-halt

---

## Future Enhancements

1. **Kubernetes Deployment** - GKE manifests for production
2. **Grafana Dashboards** - Real-time visualization
3. **Telegram Alerts** - Trade notifications
4. **Multi-Symbol Support** - Beyond ETH/USDC
5. **Latency Arbitrage** - Sub-millisecond execution paths
6. **Historical Backtesting** - Strategy validation
