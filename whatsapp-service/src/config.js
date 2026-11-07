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

function list(name) {
  return String(process.env[name] || '')
    .split(/[\s,]+/)
    .map((value) => value.trim())
    .filter(Boolean);
}

function bool(name, fallback) {
  const value = process.env[name];
  if (value === undefined) return fallback;
  return !['0', 'false', 'no', 'off'].includes(String(value).trim().toLowerCase());
}

const secret = required('WHATSAPP_SERVICE_SECRET');
if (secret.length < 24) throw new Error('WHATSAPP_SERVICE_SECRET must be at least 24 characters.');

const mainAppUrl = required('QUICK_ADS_API_URL').replace(/\/$/, '');
try {
  const parsed = new URL(mainAppUrl);
  if (!['http:', 'https:'].includes(parsed.protocol)) throw new Error('invalid protocol');
} catch {
  throw new Error('QUICK_ADS_API_URL must be a valid absolute URL, including https://.');
}

const dataDir = path.resolve(process.env.WHATSAPP_DATA_DIR || './data');
const ownerPassword = process.env.OWNER_PASSWORD?.trim() || '';
if (ownerPassword && ownerPassword.length < 12) {
  throw new Error('OWNER_PASSWORD must be at least 12 characters when set.');
}

const recipients = list('DISTRIBUTION_RECIPIENTS');
const groups = list('DISTRIBUTION_GROUPS');

export const config = {
  port: positiveInt('PORT', 3001),
  mainAppUrl,
  secret,
  dataDir,
  authDir: path.resolve(process.env.WHATSAPP_AUTH_DIR || path.join(dataDir, 'auth')),
  logLevel: process.env.LOG_LEVEL || 'info',
  messageDelayMs: positiveInt('MESSAGE_DELAY_MS', 2500),
  maxRetries: Math.min(positiveInt('SUBMISSION_MAX_RETRIES', 3), 6),
  pollIntervalMs: positiveInt('POLL_INTERVAL_MS', 15_000),
  heartbeatMs: positiveInt('LEASE_HEARTBEAT_MS', 120_000),
  mediaWaitMs: positiveInt('CONNECTION_WAIT_MS', 300_000),
  ownerPassword,
  ownerSessionSecret: process.env.OWNER_SESSION_SECRET?.trim() || secret,
  publicUrl: process.env.PUBLIC_URL?.trim() || '',
  serviceName: 'quick-ads-whatsapp-service',
  distribution: {
    recipients,
    groups,
    publishStatus: bool('PUBLISH_STATUS', true),
    includeContactCard: bool('INCLUDE_CONTACT_CARD', true),
  },
};

export const distributionConfigured = () =>
  config.distribution.recipients.length > 0 ||
  config.distribution.groups.length > 0 ||
  (config.distribution.publishStatus && config.distribution.recipients.length > 0);
