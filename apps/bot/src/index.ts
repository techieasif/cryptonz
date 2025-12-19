import { loadConfig, type AppConfig } from '@cryptonz/config';
import { initLogger } from '@cryptonz/core';
import { Orchestrator } from './orchestrator.js';

const logger = initLogger({ level: 'info', pretty: true });

async function main(): Promise<void> {
  logger.info('Starting cryptonz arbitrage bot');

  // Load configuration
  let config: AppConfig;
  try {
    config = loadConfig();
    logger.info({ symbol: config.trading.symbol, testnet: config.exchanges.binance.testnet }, 'Configuration loaded');
  } catch (error) {
    logger.fatal({ error }, 'Failed to load configuration');
    process.exit(1);
  }

  // Create and start orchestrator
  const orchestrator = new Orchestrator(config);

  // Handle graceful shutdown
  const shutdown = async (signal: string): Promise<void> => {
    logger.info({ signal }, 'Received shutdown signal');
    await orchestrator.stop();
    logger.info('Shutdown complete');
    process.exit(0);
  };

  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));

  // Log stats periodically
  orchestrator.on('started', () => {
    setInterval(() => {
      const stats = orchestrator.getStats();
      logger.info(stats, 'Bot stats');
    }, 60000); // Every minute
  });

  // Log opportunities and trades
  orchestrator.on('opportunityDetected', (opportunity) => {
    logger.info(
      {
        id: opportunity.id,
        buyExchange: opportunity.buyExchange,
        sellExchange: opportunity.sellExchange,
        netSpreadBps: opportunity.netSpreadBps.toFixed(2),
        estimatedProfit: `$${opportunity.estimatedProfitUsd}`,
      },
      'Opportunity detected'
    );
  });

  orchestrator.on('tradeExecuted', (trade) => {
    logger.info(
      {
        tradeId: trade.id,
        status: trade.status,
        symbol: trade.symbol,
      },
      'Trade executed'
    );
  });

  orchestrator.on('error', (error) => {
    logger.error({ error: error.message }, 'Orchestrator error');
  });

  // Start the bot
  try {
    await orchestrator.start();
    logger.info('Bot is running. Press Ctrl+C to stop.');
  } catch (error) {
    logger.fatal({ error }, 'Failed to start bot');
    process.exit(1);
  }
}

main().catch((error) => {
  logger.fatal({ error }, 'Unhandled error');
  process.exit(1);
});
