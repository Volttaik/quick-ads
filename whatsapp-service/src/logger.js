import pino from 'pino';
import { config } from './config.js';

export const logger = pino({
  level: config.logLevel,
  base: { service: config.serviceName },
  redact: {
    paths: [
      'secret',
      '*.secret',
      'authorization',
      '*.authorization',
      'qr',
      '*.qr',
      'password',
      '*.password',
    ],
    censor: '[redacted]',
  },
});

export const baileysLogger = pino({ level: process.env.BAILEYS_LOG_LEVEL || 'warn' });
