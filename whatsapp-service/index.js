import { config } from './src/config.js';
import { logger } from './src/logger.js';
import { ConnectionManager } from './src/connection/manager.js';
import { MainAppClient } from './src/api/client.js';
import { MessageSender } from './src/distribution/sender.js';
import { SubmissionProcessor } from './src/submissions/processor.js';
import { createOwnerServer } from './src/owner/server.js';

async function main() {
  logger.info({ port: config.port, dataDir: config.dataDir }, 'starting Quick Ads WhatsApp service');

  const connection = new ConnectionManager();
  await connection.start();

  const client = new MainAppClient();
  const processor = new SubmissionProcessor({
    client,
    connection,
    sender: new MessageSender(connection),
  });
  processor.start();

  const server = createOwnerServer({ connection, processor, client });
  server.listen(config.port, '0.0.0.0', () => {
    logger.info({ port: config.port }, 'owner console and health endpoint listening');
  });

  let closing = false;
  const shutdown = async (signal) => {
    if (closing) return;
    closing = true;
    logger.info({ signal }, 'shutting down');
    processor.stop();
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
