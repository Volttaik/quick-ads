import { config } from '../config.js';
import { logger } from '../logger.js';
import { classifyGroupJoinError, errorMessage, isPermanentWhatsAppError } from '../utils/errors.js';
import { RateLimiter } from '../queue/rate-limiter.js';
import { MessageSender } from '../distribution/sender.js';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export class CampaignRunner {
  constructor({ client, connection, outboundStore, sender }) {
    this.client = client;
    this.connection = connection;
    this.outboundStore = outboundStore;
    this.sender = sender || new MessageSender(connection);
    this.campaigns = new Map();
    this.limiter = new RateLimiter(config.messageDelayMs);
    this.recoveryTimer = null;
    this.deliverySeen = new Set();
    connection.onDelivered((messageId) => void this.handleDelivery(messageId));
  }

  snapshot(state) {
    return {
      campaignId: state.id,
      status: state.status,
      paused: state.paused,
      cancelled: state.cancelled,
      processed: state.processed,
      failed: state.failed,
      skipped: state.skipped,
      lastError: state.lastError,
      startedAt: state.startedAt,
      finishedAt: state.finishedAt,
    };
  }

  async start(campaignId) {
    const existing = this.campaigns.get(campaignId);
    if (existing && ['running', 'paused', 'waiting'].includes(existing.status)) {
      return this.snapshot(existing);
    }
    const payload = await this.client.getCampaign(campaignId);
    const state = {
      id: campaignId,
      status: 'waiting',
      paused: false,
      cancelled: false,
      processed: 0,
      failed: 0,
      skipped: 0,
      lastError: '',
      startedAt: new Date().toISOString(),
      finishedAt: null,
      promise: null,
    };
    this.campaigns.set(campaignId, state);
    if (!payload.hasWork || !payload.ad) {
      state.status = 'completed';
      state.finishedAt = new Date().toISOString();
      return this.snapshot(state);
    }
    state.promise = this.process(state, payload).catch((error) => {
      state.status = 'error';
      state.lastError = errorMessage(error);
      state.finishedAt = new Date().toISOString();
      logger.error({ campaignId, error: state.lastError }, 'campaign processing failed');
    });
    return this.snapshot(state);
  }

  async process(state, payload) {
    const destinations = Array.isArray(payload.destinations) ? payload.destinations : [];
    const recipients = Array.isArray(payload.recipients)
      ? payload.recipients
      : destinations.filter((destination) => destination.type === 'recipient').map((destination) => destination.recipient).filter(Boolean);
    const queue = [...destinations];
    let cursor = 0;
    const shouldAbort = () => state.cancelled;
    state.status = this.connection.isConnected() ? 'running' : 'waiting';

    const worker = async () => {
      while (!state.cancelled) {
        await this.waitWhilePaused(state);
        if (state.cancelled) break;
        const index = cursor;
        cursor += 1;
        if (index >= queue.length) break;
        const destination = queue[index];

        if (!(await this.waitForConnection(state))) break;
        if (!(await this.limiter.wait(shouldAbort))) break;
        await this.processDestination(state, destination, payload.ad, recipients);
        state.processed += 1;
      }
    };

    const workers = Array.from({ length: Math.min(config.concurrency, Math.max(1, queue.length)) }, () => worker());
    await Promise.all(workers);
    state.status = state.cancelled ? 'cancelled' : 'completed';
    state.finishedAt = new Date().toISOString();
    logger.info({ campaignId: state.id, status: state.status, processed: state.processed }, 'campaign processing finished');
  }

  async waitWhilePaused(state) {
    if (state.paused) state.status = 'paused';
    while (state.paused && !state.cancelled) {
      await sleep(500);
    }
    if (!state.cancelled && state.status === 'paused') state.status = 'running';
  }

  async waitForConnection(state) {
    let logged = false;
    while (!state.cancelled) {
      await this.waitWhilePaused(state);
      if (state.cancelled) return false;
      if (this.connection.isConnected()) {
        if (state.status === 'waiting') state.status = 'running';
        return true;
      }
      if (state.status !== 'paused') state.status = 'waiting';
      if (!logged) {
        logger.warn({ campaignId: state.id }, 'campaign waiting for WhatsApp connection');
        logged = true;
      }
      await sleep(1000);
    }
    return false;
  }

  async processDestination(state, destination, ad, recipients) {
    for (let attempt = 1; attempt <= config.maxRetries; attempt += 1) {
      await this.waitWhilePaused(state);
      if (state.cancelled) return;
      if (!(await this.waitForConnection(state))) return;

      try {
        await this.client.reportEvent({
          campaignId: state.id,
          destinationId: destination.id,
          event: 'processing',
          attempts: attempt,
        });
        const sent = await this.send(destination, ad, recipients, state);
        // A skipped destination already recorded its outcome; it has no
        // message id and must not be re-reported as a failed send.
        if (sent === null) return;
        const messageId = sent?.key?.id;
        if (!messageId) throw new Error('WhatsApp did not return a message id.');

        await this.outboundStore.add(messageId, {
          campaignId: state.id,
          destinationId: destination.id,
        });
        await this.client.reportEvent({
          campaignId: state.id,
          destinationId: destination.id,
          event: 'sent',
          messageId,
          attempts: attempt,
        });
        return;
      } catch (error) {
        if (error?.skip === true) {
          state.skipped += 1;
          return;
        }
        const permanent = error?.permanent === true || isPermanentWhatsAppError(error);
        state.failed += 1;
        state.lastError = errorMessage(error);
        await this.client.reportEvent({
          campaignId: state.id,
          destinationId: destination.id,
          event: 'failed',
          error: errorMessage(error).slice(0, 2000),
          permanent: permanent || attempt >= config.maxRetries,
          attempts: attempt,
        });
        if (permanent || attempt >= config.maxRetries) {
          logger.warn({ campaignId: state.id, destinationId: destination.id, attempts: attempt, error: state.lastError }, 'destination failed permanently');
          return;
        }
        const backoff = Math.min(30_000, 2_000 * 2 ** (attempt - 1));
        logger.info({ campaignId: state.id, destinationId: destination.id, attempt, backoff }, 'retrying destination');
        await sleep(backoff);
      }
    }
  }

  async send(destination, ad, recipients, state) {
    if (destination.type === 'recipient') {
      const recipient = destination.recipient;
      if (!recipient) {
        await this.skip(state, destination, 'Recipient no longer exists.');
        return null;
      }
      if (recipient.consentStatus !== 'subscribed') {
        await this.skip(state, destination, 'Recipient has not opted in to advertising messages.');
        return null;
      }
      return this.sender.sendToRecipient(recipient, ad);
    }

    if (destination.type === 'group') {
      const group = destination.group;
      if (!group) {
        await this.skip(state, destination, 'Group no longer exists.');
        return null;
      }
      if (!group.allowsPromotions) {
        await this.skip(state, destination, 'Group rules do not permit promotional messages.');
        return null;
      }
      if (group.status !== 'joined' || !group.whatsappGroupId) {
        try {
          const metadata = await this.connection.joinGroup(group.inviteUrl);
          group.whatsappGroupId = metadata.whatsappGroupId;
          group.name = metadata.name || group.name;
          group.status = 'joined';
          await this.client.reportGroup(group.id, {
            whatsappGroupId: metadata.whatsappGroupId,
            name: metadata.name,
            memberCount: metadata.memberCount,
            status: 'joined',
          }).catch((error) => logger.error({ groupId: group.id, error: errorMessage(error) }, 'could not report group join'));
        } catch (error) {
          const status = classifyGroupJoinError(error);
          await this.client.reportGroup(group.id, {
            status,
            error: errorMessage(error).slice(0, 1000),
          }).catch((reportError) => logger.error({ groupId: group.id, error: errorMessage(reportError) }, 'could not report group failure'));
          await this.skip(state, destination, `Could not join group (${status}): ${errorMessage(error)}`);
          return null;
        }
      }
      return this.sender.sendToGroup(group, ad);
    }

    if (destination.type === 'status') {
      return this.sender.sendToStatus(recipients, ad);
    }

    throw new Error(`Unknown destination type: ${destination.type}`);
  }

  async skip(state, destination, reason) {
    state.skipped += 1;
    await this.client.reportEvent({
      campaignId: state.id,
      destinationId: destination.id,
      event: 'skipped',
      error: reason,
    });
    logger.info({ campaignId: state.id, destinationId: destination.id, reason }, 'destination skipped');
  }

  async handleDelivery(messageId) {
    if (this.deliverySeen.has(messageId)) return;
    const entry = this.outboundStore.get(messageId);
    if (!entry) return;
    this.deliverySeen.add(messageId);
    if (this.deliverySeen.size > 20_000) this.deliverySeen.clear();
    try {
      await this.client.reportEvent({
        campaignId: entry.campaignId,
        destinationId: entry.destinationId,
        event: 'delivered',
        messageId,
      });
      await this.outboundStore.remove(messageId);
      logger.info({ messageId, campaignId: entry.campaignId }, 'delivery receipt recorded');
    } catch (error) {
      this.deliverySeen.delete(messageId);
      logger.error({ messageId, error: errorMessage(error) }, 'could not report delivery receipt');
    }
  }

  pause(campaignId) {
    const state = this.campaigns.get(campaignId);
    if (!state) return null;
    state.paused = true;
    state.status = 'paused';
    return this.snapshot(state);
  }

  resume(campaignId) {
    const state = this.campaigns.get(campaignId);
    if (!state) return null;
    state.paused = false;
    if (state.status === 'paused' || state.status === 'waiting') state.status = 'running';
    return this.snapshot(state);
  }

  cancel(campaignId) {
    const state = this.campaigns.get(campaignId);
    if (!state) return null;
    state.cancelled = true;
    state.status = 'cancelled';
    return this.snapshot(state);
  }

  status(campaignId) {
    const state = this.campaigns.get(campaignId);
    return state ? this.snapshot(state) : null;
  }

  async recover() {
    try {
      const data = await this.client.runnableCampaigns();
      for (const campaignId of data.campaignIds || []) {
        if (!this.campaigns.has(campaignId)) {
          logger.info({ campaignId }, 'recovering running campaign');
          await this.start(campaignId).catch((error) => {
            logger.error({ campaignId, error: errorMessage(error) }, 'could not recover campaign');
          });
        }
      }
    } catch (error) {
      logger.warn({ error: errorMessage(error) }, 'campaign recovery poll failed');
    }
  }

  startRecoveryLoop() {
    void this.recover();
    this.recoveryTimer = setInterval(() => void this.recover(), config.recoveryPollMs);
  }

  stop() {
    if (this.recoveryTimer) clearInterval(this.recoveryTimer);
    this.recoveryTimer = null;
    for (const state of this.campaigns.values()) state.cancelled = true;
  }
}
