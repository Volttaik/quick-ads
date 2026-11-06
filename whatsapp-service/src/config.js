import path from 'node:path';

function required(name) {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`${name} is required.`);
  return value;
}

function positiveInt(name, fallback) {
  const value = Number(process.env[name]);
  return Number.isFinite(value) && value > 0 ? Math.floor(value) : fallback;
}

const secret = required('WHATSAPP_SERVICE_SECRET');
if (secret.length < 24) throw new Error('WHATSAPP_SERVICE_SECRET must be at least 24 characters.');

const mainAppUrl = required('QUICK_ADS_API_URL').replace(/\/$/, '');
try {
  new URL(mainAppUrl);
} catch {
  throw new Error('QUICK_ADS_API_URL must be a valid absolute URL.');
}

const dataDir = path.resolve(process.env.WHATSAPP_DATA_DIR || './data');

export const config = {
  port: positiveInt('PORT', 3001),
  mainAppUrl,
  secret,
  dataDir,
  authDir: path.resolve(process.env.WHATSAPP_AUTH_DIR || path.join(dataDir, 'auth')),
  logLevel: process.env.LOG_LEVEL || 'info',
  concurrency: Math.min(positiveInt('CAMPAIGN_CONCURRENCY', 2), 5),
  messageDelayMs: positiveInt('MESSAGE_DELAY_MS', 2500),
  maxRetries: Math.min(positiveInt('CAMPAIGN_MAX_RETRIES', 3), 6),
  recoveryPollMs: positiveInt('RECOVERY_POLL_MS', 60_000),
  serviceName: 'quick-ads-whatsapp-service',
};
