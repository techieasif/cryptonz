# Cryptonz

A TypeScript-based cryptocurrency spatial arbitrage bot for Binance, Bybit, and Hyperliquid.

## Quick Start

### Prerequisites

- Node.js 20+
- pnpm 8+
- Docker & Docker Compose

### Installation

```bash
# Clone the repository
git clone <repo-url>
cd cryptonz

# Install dependencies
pnpm install

# Build all packages
pnpm build
```

### Configuration

```bash
# Copy the example environment file
cp .env.example .env

# Edit with your credentials
nano .env
```

Required environment variables:

```bash
# At minimum, you need API credentials for the exchanges you want to use
BINANCE_API_KEY=your_key
BINANCE_API_SECRET=your_secret
BYBIT_API_KEY=your_key
BYBIT_API_SECRET=your_secret
HYPERLIQUID_PRIVATE_KEY=0x...
```

### Start Infrastructure

```bash
# Start Redis and PostgreSQL
docker-compose up -d

# Verify containers are running
docker-compose ps
```

### Run the Bot

```bash
# Development mode (with hot reload)
pnpm dev

# Or production mode
pnpm start
```

## Project Structure

```
cryptonz/
├── packages/
│   ├── core/                 # Shared types and utilities
│   ├── config/               # Configuration management
│   ├── exchange-connectors/  # Exchange adapters
│   ├── price-feed/           # Price aggregation
│   ├── opportunity-detector/ # Arbitrage detection
│   ├── risk-manager/         # Risk controls
│   └── execution-engine/     # Trade execution
├── apps/
│   └── bot/                  # Main application
├── docker-compose.yml        # Local infrastructure
└── init.sql                  # Database schema
```

## Scripts

| Command | Description |
|---------|-------------|
| `pnpm install` | Install all dependencies |
| `pnpm build` | Build all packages |
| `pnpm dev` | Run bot in development mode |
| `pnpm start` | Run bot in production mode |
| `pnpm clean` | Clean all build artifacts |
| `pnpm lint` | Run ESLint |
| `pnpm typecheck` | Run TypeScript type checking |

## Configuration Options

### Trading

| Variable | Default | Description |
|----------|---------|-------------|
| `TRADING_SYMBOL` | `ETH/USDC` | Trading pair |
| `MIN_SPREAD_BPS` | `15` | Minimum net spread (basis points) |
| `ORDER_TYPE` | `limit` | Order type: limit, market, ioc |
| `SLIPPAGE_TOLERANCE_BPS` | `5` | Slippage tolerance |
| `PARTIAL_FILL_STRATEGY` | `unwind` | Handle partial fills: unwind, retry, manual |

### Risk Management

| Variable | Default | Description |
|----------|---------|-------------|
| `MAX_POSITION_SIZE_USD` | `10000` | Maximum trade size in USD |
| `MAX_DAILY_LOSS_USD` | `500` | Daily loss limit |
| `MAX_HOURLY_LOSS_USD` | `100` | Hourly loss limit |
| `MIN_BALANCE_PER_EXCHANGE` | `1000` | Minimum balance per exchange |
| `MAX_CONCURRENT_TRADES` | `1` | Maximum concurrent trades |

### Infrastructure

| Variable | Default | Description |
|----------|---------|-------------|
| `REDIS_URL` | `redis://localhost:6379` | Redis connection URL |
| `POSTGRES_URL` | `postgres://...` | PostgreSQL connection URL |
| `LOG_LEVEL` | `info` | Log level: trace, debug, info, warn, error |
| `LOG_PRETTY` | `true` | Pretty print logs |

## Testnet vs Mainnet

The bot is configured for **testnet by default**. To switch to mainnet:

```bash
BINANCE_TESTNET=false
BYBIT_TESTNET=false
HYPERLIQUID_TESTNET=false
```

**Warning:** Only use mainnet after thorough testing on testnet!

## How It Works

1. **Connect** - Establishes WebSocket connections to all exchanges
2. **Subscribe** - Subscribes to price feeds for the trading symbol
3. **Aggregate** - Collects prices and identifies best bid/ask per exchange
4. **Detect** - Calculates spreads and filters opportunities above threshold
5. **Validate** - Runs risk checks (balance, limits, circuit breaker)
6. **Execute** - Places parallel buy/sell orders on different exchanges
7. **Reconcile** - Handles fills, partial fills, and failures

## Documentation

- [System Design](./cryptonz.md) - Detailed architecture and data flow

## Development

### Adding a New Exchange

1. Create a new connector in `packages/exchange-connectors/src/<exchange>/`
2. Extend `ExchangeConnector` base class
3. Implement required methods: `connect`, `disconnect`, `subscribeTicker`, `placeOrder`, etc.
4. Register in `packages/exchange-connectors/src/index.ts`
5. Add configuration schema in `packages/config/src/schema.ts`

### Running Tests

```bash
# Run all tests
pnpm test

# Run tests for a specific package
pnpm --filter @cryptonz/core test
```

## License

MIT
