-- Initial database schema for cryptonz arbitrage bot
-- This file is run automatically when the PostgreSQL container starts

-- Enable UUID extension
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- Trades table: records of executed arbitrage trades
CREATE TABLE IF NOT EXISTS trades (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    opportunity_id VARCHAR(64) NOT NULL,
    symbol VARCHAR(20) NOT NULL,

    -- Buy side
    buy_exchange VARCHAR(20) NOT NULL,
    buy_order_id VARCHAR(100),
    buy_price DECIMAL(18, 8) NOT NULL,
    buy_quantity DECIMAL(18, 8) NOT NULL,
    buy_fee DECIMAL(18, 8) DEFAULT 0,
    buy_fee_asset VARCHAR(10),

    -- Sell side
    sell_exchange VARCHAR(20) NOT NULL,
    sell_order_id VARCHAR(100),
    sell_price DECIMAL(18, 8) NOT NULL,
    sell_quantity DECIMAL(18, 8) NOT NULL,
    sell_fee DECIMAL(18, 8) DEFAULT 0,
    sell_fee_asset VARCHAR(10),

    -- P&L
    gross_pnl DECIMAL(18, 8),
    total_fees DECIMAL(18, 8),
    net_pnl DECIMAL(18, 8),

    -- Metrics
    expected_spread_bps DECIMAL(10, 4),
    actual_spread_bps DECIMAL(10, 4),
    slippage_bps DECIMAL(10, 4),
    execution_time_ms INTEGER,

    -- Status
    status VARCHAR(20) NOT NULL DEFAULT 'pending',
    error_message TEXT,

    -- Timestamps
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    completed_at TIMESTAMPTZ,

    -- Indexes for common queries
    CONSTRAINT valid_status CHECK (status IN ('pending', 'executing', 'success', 'partial', 'failed', 'unwinding'))
);

CREATE INDEX IF NOT EXISTS idx_trades_symbol ON trades(symbol);
CREATE INDEX IF NOT EXISTS idx_trades_status ON trades(status);
CREATE INDEX IF NOT EXISTS idx_trades_created_at ON trades(created_at);
CREATE INDEX IF NOT EXISTS idx_trades_buy_exchange ON trades(buy_exchange);
CREATE INDEX IF NOT EXISTS idx_trades_sell_exchange ON trades(sell_exchange);

-- Orders table: individual order records
CREATE TABLE IF NOT EXISTS orders (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    trade_id UUID REFERENCES trades(id),
    exchange_id VARCHAR(20) NOT NULL,
    exchange_order_id VARCHAR(100),
    client_order_id VARCHAR(100),

    symbol VARCHAR(20) NOT NULL,
    side VARCHAR(4) NOT NULL,
    order_type VARCHAR(10) NOT NULL,

    requested_price DECIMAL(18, 8),
    requested_quantity DECIMAL(18, 8) NOT NULL,

    filled_quantity DECIMAL(18, 8) DEFAULT 0,
    avg_fill_price DECIMAL(18, 8),

    fee DECIMAL(18, 8) DEFAULT 0,
    fee_asset VARCHAR(10),

    status VARCHAR(20) NOT NULL DEFAULT 'pending',
    error_message TEXT,

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT valid_side CHECK (side IN ('buy', 'sell')),
    CONSTRAINT valid_order_type CHECK (order_type IN ('limit', 'market', 'ioc')),
    CONSTRAINT valid_order_status CHECK (status IN ('pending', 'open', 'partially_filled', 'filled', 'cancelled', 'rejected', 'expired'))
);

CREATE INDEX IF NOT EXISTS idx_orders_trade_id ON orders(trade_id);
CREATE INDEX IF NOT EXISTS idx_orders_exchange_id ON orders(exchange_id);
CREATE INDEX IF NOT EXISTS idx_orders_status ON orders(status);
CREATE INDEX IF NOT EXISTS idx_orders_created_at ON orders(created_at);

-- Daily P&L summary table
CREATE TABLE IF NOT EXISTS pnl_daily (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    date DATE NOT NULL UNIQUE,

    total_trades INTEGER DEFAULT 0,
    successful_trades INTEGER DEFAULT 0,
    failed_trades INTEGER DEFAULT 0,

    gross_pnl DECIMAL(18, 8) DEFAULT 0,
    total_fees DECIMAL(18, 8) DEFAULT 0,
    net_pnl DECIMAL(18, 8) DEFAULT 0,

    total_volume_usd DECIMAL(18, 8) DEFAULT 0,
    avg_spread_bps DECIMAL(10, 4),
    avg_execution_time_ms DECIMAL(10, 2),

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_pnl_daily_date ON pnl_daily(date);

-- Opportunities log (for analysis)
CREATE TABLE IF NOT EXISTS opportunities (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    opportunity_id VARCHAR(64) NOT NULL,
    symbol VARCHAR(20) NOT NULL,

    buy_exchange VARCHAR(20) NOT NULL,
    buy_price DECIMAL(18, 8) NOT NULL,
    sell_exchange VARCHAR(20) NOT NULL,
    sell_price DECIMAL(18, 8) NOT NULL,

    gross_spread_bps DECIMAL(10, 4) NOT NULL,
    net_spread_bps DECIMAL(10, 4) NOT NULL,
    max_quantity DECIMAL(18, 8),

    was_executed BOOLEAN DEFAULT FALSE,
    execution_reason VARCHAR(50), -- 'executed', 'filtered', 'stale', 'risk_rejected', etc.

    detected_at TIMESTAMPTZ NOT NULL,
    price_timestamp TIMESTAMPTZ NOT NULL,

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_opportunities_symbol ON opportunities(symbol);
CREATE INDEX IF NOT EXISTS idx_opportunities_detected_at ON opportunities(detected_at);
CREATE INDEX IF NOT EXISTS idx_opportunities_was_executed ON opportunities(was_executed);

-- Circuit breaker events log
CREATE TABLE IF NOT EXISTS circuit_breaker_events (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    event_type VARCHAR(20) NOT NULL, -- 'trip', 'reset'
    reason TEXT,
    triggered_by VARCHAR(50), -- 'loss_limit', 'consecutive_failures', 'connector_down', 'manual'
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_circuit_breaker_created_at ON circuit_breaker_events(created_at);

-- Grant permissions (useful if running with different users)
GRANT ALL PRIVILEGES ON ALL TABLES IN SCHEMA public TO cryptonz;
GRANT ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA public TO cryptonz;
