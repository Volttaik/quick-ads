import { mkdir, rm } from 'node:fs/promises';
import makeWASocket, {
  Browsers,
  DisconnectReason,
  fetchLatestBaileysVersion,
  useMultiFileAuthState,
} from '@whiskeysockets/baileys';
import { config } from '../config.js';
import { baileysLogger, logger } from '../logger.js';
import { errorMessage } from '../utils/errors.js';

function jidDigits(value) {
  return String(value || '').split('@')[0].split(':')[0].replace(/\D/g, '');
}

export class ConnectionManager {
  constructor() {
    this.socket = null;
    this.status = 'connecting';
    this.qr = null;
    this.phoneNumber = '';
    this.lastConnectedAt = null;
    this.lastError = '';
    this.reconnectAttempts = 0;
    this.reconnectTimer = null;
    this.stopping = false;
    this.connecting = false;
    this.pairing = null;
    this.deliveryListeners = new Set();
  }

  onDelivered(listener) {
    this.deliveryListeners.add(listener);
    return () => this.deliveryListeners.delete(listener);
  }

  emitDelivered(messageId, timestamp) {
    for (const listener of this.deliveryListeners) {
      try {
        listener(messageId, timestamp);
      } catch (error) {
        logger.error({ error: errorMessage(error) }, 'delivery listener failed');
      }
    }
  }

  snapshot() {
    return {
      status: this.status,
      phoneNumber: this.phoneNumber,
      qr: this.qr,
      pairingCode: this.pairing?.code || null,
      pairingPhone: this.pairing?.phone || null,
      pairingExpiresAt: this.pairing?.expiresAt || null,
      registered: Boolean(this.socket?.authState?.creds?.registered),
      lastConnectedAt: this.lastConnectedAt,
      lastError: this.lastError,
    };
  }

  /**
   * Requests a linked-device pairing code for an international phone number.
   * The code is short lived and only valid while the socket is unregistered.
   */
  async requestPairingCode(phoneNumber) {
    const digits = String(phoneNumber || '').replace(/\D/g, '');
    if (digits.length < 8 || digits.length > 15) {
      throw new Error('Enter the WhatsApp number in international format, including the country code.');
    }
    if (this.isConnected()) throw new Error('WhatsApp is already connected.');
    if (!this.socket) throw new Error('The WhatsApp socket is still starting. Try again in a moment.');
    if (this.socket.authState?.creds?.registered) {
      throw new Error('This session is already paired. Sign out of the linked device before pairing again.');
    }

    const code = await this.socket.requestPairingCode(digits);
    this.pairing = {
      phone: digits,
      code,
      requestedAt: new Date().toISOString(),
      expiresAt: new Date(Date.now() + 60_000).toISOString(),
    };
    this.status = 'connecting';
    this.lastError = '';
    logger.info({ phone: digits }, 'WhatsApp pairing code requested');
    return this.snapshot();
  }

  /**
   * Recreates the socket so an expired QR code is regenerated. Passing
   * clearSession removes the stored credentials first, which is required when
   * the linked device was removed from WhatsApp.
   */
  async restart({ clearSession = false } = {}) {
    this.stopping = false;
    this.reconnectAttempts = 0;
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    try {
      this.socket?.end(undefined);
    } catch {
      // The socket may already be closed.
    }
    this.socket = null;
    this.qr = null;
    this.pairing = null;
    this.status = 'connecting';
    this.lastError = '';
    if (clearSession) {
      await rm(config.authDir, { recursive: true, force: true });
    }
    await mkdir(config.authDir, { recursive: true });
    await this.connect();
    return this.snapshot();
  }

  isConnected() {
    return this.status === 'connected' && Boolean(this.socket);
  }

  async start() {
    await mkdir(config.authDir, { recursive: true });
    await this.connect();
  }

  async connect() {
    if (this.connecting || this.stopping) return;
    this.connecting = true;
    this.status = this.status === 'connected' ? 'connecting' : this.status;
    try {
      const { state, saveCreds } = await useMultiFileAuthState(config.authDir);
      const { version } = await fetchLatestBaileysVersion();
      const socket = makeWASocket({
        version,
        auth: state,
        logger: baileysLogger,
        browser: Browsers.macOS('Desktop'),
        printQRInTerminal: false,
        syncFullHistory: false,
        markOnlineOnConnect: false,
        generateHighQualityLinkPreview: false,
        getMessage: async () => undefined,
      });
      this.socket = socket;

      socket.ev.on('creds.update', saveCreds);
      // Baileys may generate credentials during socket construction, before
      // the creds.update listener is attached. Persist them immediately so an
      // unpaired or freshly linked session survives a service restart.
      await saveCreds();
      socket.ev.on('connection.update', (update) => {
        void this.handleConnectionUpdate(update);
      });
      socket.ev.on('messages.update', (updates) => {
        for (const item of updates) {
          const status = Number(item.update?.status);
          if (status >= 3 && item.key?.id) {
            this.emitDelivered(item.key.id, new Date());
          }
        }
      });
      socket.ev.on('message-receipt.update', (updates) => {
        for (const item of updates) {
          if ((item.receipt?.receiptTimestamp || item.receipt?.readTimestamp) && item.key?.id) {
            const seconds = Number(item.receipt.receiptTimestamp || item.receipt.readTimestamp);
            this.emitDelivered(item.key.id, new Date(seconds ? seconds * 1000 : Date.now()));
          }
        }
      });
      logger.info({ version }, 'Baileys socket created');
    } catch (error) {
      this.lastError = errorMessage(error);
      this.status = 'error';
      logger.error({ error: this.lastError }, 'failed to create Baileys socket');
      this.scheduleReconnect();
    } finally {
      this.connecting = false;
    }
  }

  async handleConnectionUpdate(update) {
    if (update.qr) {
      this.qr = update.qr;
      this.status = 'qr';
      this.lastError = '';
      logger.info('WhatsApp QR code updated; waiting for a linked-device scan');
    }
    if (update.connection === 'connecting') {
      if (this.status !== 'qr') this.status = 'connecting';
    }
    if (update.connection === 'open') {
      this.status = 'connected';
      this.qr = null;
      this.pairing = null;
      this.lastError = '';
      this.reconnectAttempts = 0;
      this.lastConnectedAt = new Date().toISOString();
      this.phoneNumber = jidDigits(this.socket?.user?.id);
      logger.info({ phoneNumber: this.phoneNumber }, 'WhatsApp connected');
      if (this.reconnectTimer) {
        clearTimeout(this.reconnectTimer);
        this.reconnectTimer = null;
      }
    }
    if (update.connection === 'close') {
      const statusCode = Number(update.lastDisconnect?.error?.output?.statusCode);
      const loggedOut = statusCode === DisconnectReason.loggedOut;
      this.status = loggedOut ? 'disconnected' : 'connecting';
      this.qr = null;
      this.pairing = null;
      this.phoneNumber = '';
      this.lastError = update.lastDisconnect?.error
        ? errorMessage(update.lastDisconnect.error)
        : `Connection closed (${statusCode || 'unknown'}).`;
      logger.warn({ statusCode, loggedOut, error: this.lastError }, 'WhatsApp connection closed');
      try {
        this.socket?.end(undefined);
      } catch {
        // The socket may already be closed.
      }
      this.socket = null;
      if (loggedOut) {
        logger.error('WhatsApp linked device was logged out. Scan a new QR code to reconnect.');
        return;
      }
      this.scheduleReconnect();
    }
  }

  scheduleReconnect() {
    if (this.stopping || this.reconnectTimer) return;
    this.reconnectAttempts += 1;
    const delay = Math.min(60_000, 5_000 * 2 ** Math.min(this.reconnectAttempts - 1, 4));
    logger.info({ delayMs: delay }, 'scheduling WhatsApp reconnect');
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      void this.connect();
    }, delay);
  }

  async waitUntilConnected({ timeoutMs = 30_000, shouldAbort = () => false } = {}) {
    const started = Date.now();
    while (Date.now() - started < timeoutMs) {
      if (this.isConnected()) return true;
      if (shouldAbort()) return false;
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
    return this.isConnected();
  }

  async sendMessage(jid, content, options = {}) {
    if (!this.socket || !this.isConnected()) {
      throw new Error('WhatsApp is not connected.');
    }
    return this.socket.sendMessage(jid, content, options);
  }

  async joinGroup(inviteUrl) {
    if (!this.socket || !this.isConnected()) {
      throw new Error('WhatsApp is not connected.');
    }
    let url;
    try {
      url = new URL(inviteUrl);
    } catch {
      throw new Error('Invalid WhatsApp group invitation link.');
    }
    if (!/chat\.whatsapp\.com$/i.test(url.hostname)) {
      throw new Error('Invalid WhatsApp group invitation link.');
    }
    const code = url.pathname.split('/').filter(Boolean).pop();
    if (!code) throw new Error('Invalid WhatsApp group invitation code.');

    const groupId = await this.socket.groupAcceptInvite(code);
    let metadata = null;
    try {
      metadata = await this.socket.groupMetadata(groupId);
    } catch (error) {
      logger.warn({ groupId, error: errorMessage(error) }, 'joined group but could not read metadata');
    }
    return {
      whatsappGroupId: groupId,
      name: metadata?.subject,
      memberCount: metadata?.participants?.length,
      status: 'joined',
    };
  }

  async stop() {
    this.stopping = true;
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    this.reconnectTimer = null;
    try {
      this.socket?.end(undefined);
    } catch {
      // Ignore shutdown errors.
    }
    this.socket = null;
    this.status = 'disconnected';
  }
}
