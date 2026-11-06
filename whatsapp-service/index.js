import { config } from './src/config.js';
import { logger } from './src/logger.js';
import { ConnectionManager } from './src/connection/manager.js';
import { MainAppClient } from './src/api/client.js';
import { OutboundStore } from './src/queue/outbound-store.js';
import { CampaignRunner } from './src/campaigns/runner.js';
import { createApiServer } from './src/api/server.js';

async function main() {
  logger.info({ port: config.port, dataDir: config.dataDir }, 'starting Quick Ads WhatsApp Ad Service');

  const outbound = new OutboundStore(config.dataDir);
  await outbound.load();

  const connection = new ConnectionManager();
  await connection.start();

  const client = new MainAppClient();
  const runner = new CampaignRunner({ client, connection, outboundStore: outbound });
  runner.startRecoveryLoop();

  const server = createApiServer({ connection, runner });
  server.listen(config.port, '0.0.0.0', () => {
    logger.info({ port: config.port }, 'Ad Service API listening');
  });

  let closing = false;
  const shutdown = async (signal) => {
    if (closing) return;
    closing = true;
    logger.info({ signal }, 'shutting down');
    runner.stop();
    server.close();
    await connection.stop();
    setTimeout(() => process.exit(0), 1000).unref();
  };
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('unhandledRejection', (error) => {
    logger.error({ error: error?.message || String(error) }, 'unhandled promise rejection');
  });
  process.on('uncaughtException', (error) => {
    logger.fatal({ error: error.message, stack: error.stack }, 'uncaught exception');
    process.exit(1);
  });
}

main().catch((error) => {
  logger.fatal({ error: error.message, stack: error.stack }, 'service failed to start');
  process.exit(1);
});
