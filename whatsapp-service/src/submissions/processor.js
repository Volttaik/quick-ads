import { randomUUID } from 'node:crypto';
import os from 'node:os';
import { config, distributionConfigured } from '../config.js';
import { logger } from '../logger.js';
import { downloadMedia } from '../media/download.js';
import { RateLimiter } from '../queue/rate-limiter.js';
import { MessageSender } from '../distribution/sender.js';
import { errorMessage, isPermanentWhatsAppError } from '../utils/errors.js';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export class SubmissionProcessor {
  constructor({ client, connection, sender }) {
    this.client = client;
    this.connection = connection;
    this.sender = sender || new MessageSender(connection);
    this.workerId = `${os.hostname()}:${process.pid}:${randomUUID().slice(0, 8)}`;
    this.limiter = new RateLimiter(config.messageDelayMs);
    this.timer = null;
    this.busy = false;
    this.stopping = false;
    this.leaseLost = false;
    this.current = null;
    this.lastError = '';
    this.lastResult = null;
    this.counts = { published: 0, failed: 0 };
    this.recentErrors = [];
    this.recentDestinations = [];
  }

  start() {
    if (!distributionConfigured()) {
      this.lastError = 'No distribution destinations configured. Set DISTRIBUTION_RECIPIENTS, DISTRIBUTION_GROUPS or PUBLISH_STATUS.';
      logger.error(this.lastError);
    }
    void this.tick();
    this.timer = setInterval(() => void this.tick(), config.pollIntervalMs);
    logger.info(
      {
        pollIntervalMs: config.pollIntervalMs,
        recipients: config.distribution.recipients.length,
        groups: config.distribution.groups.length,
        publishStatus: config.distribution.publishStatus,
      },
      'submission queue polling started',
    );
  }

  recordError(message) {
    this.lastError = message;
    this.recentErrors.unshift({ at: new Date().toISOString(), message });
    this.recentErrors = this.recentErrors.slice(0, 20);
  }

  async tick() {
    if (this.busy || this.stopping) return;
    if (!distributionConfigured()) return;
    if (!this.connection.isConnected()) {
      this.lastError = 'Waiting for the WhatsApp connection before claiming submissions.';
      return;
    }

    this.busy = true;
    try {
      const data = await this.client.claimSubmission(this.workerId);
      const submission = data?.submission;
      if (!submission) return;
      this.lastError = '';
      await this.process(submission);
    } catch (error) {
      this.recordError(errorMessage(error));
      logger.error({ error: this.lastError }, 'submission claim failed');
    } finally {
      this.busy = false;
    }
  }

  destinations() {
    return [
      ...config.distribution.recipients.map((phone) => ({
        type: 'recipient',
        address: phone,
        recipient: { whatsappId: phone, consentStatus: 'subscribed' },
      })),
      ...config.distribution.groups.map((jid) => ({
        type: 'group',
        address: jid,
        group: { whatsappGroupId: jid, allowsPromotions: true },
      })),
      ...(config.distribution.publishStatus && config.distribution.recipients.length > 0
        ? [{ type: 'status', address: 'status@broadcast' }]
        : []),
    ];
  }

  async process(submission) {
    const destinations = this.destinations();
    const startedAt = new Date().toISOString();
    this.current = {
      submissionId: submission.submissionId,
      advertisementId: submission.advertisementId,
      title: submission.title,
      startedAt,
      processed: 0,
      total: destinations.length,
    };
    this.leaseLost = false;

    const heartbeat = setInterval(() => {
      this.client
        .heartbeat(submission.submissionId, this.workerId)
        .catch((error) => {
          if (Number(error?.status || error?.statusCode) === 409) {
            this.leaseLost = true;
            this.recordError('The submission lease was lost or reclaimed.');
            logger.error({ submissionId: submission.submissionId }, 'submission lease lost');
          }
        });
    }, config.heartbeatMs);
    heartbeat.unref?.();

    logger.info(
      { submissionId: submission.submissionId, title: submission.title, destinations: destinations.length },
      'processing advertisement submission',
    );

    const results = [];
    let media = null;
    let fatal = '';

    try {
      if (submission.media?.url) {
        media = await downloadMedia(submission.media.url);
      }

      for (const destination of destinations) {
        if (this.leaseLost) break;
        if (!(await this.waitForConnection())) {
          fatal = 'WhatsApp stayed disconnected while the submission was processing.';
          results.push({ ...this.resultFor(destination), status: 'failed', error: fatal });
          break;
        }
        if (!(await this.limiter.wait(() => this.leaseLost || this.stopping))) break;
        const result = await this.deliver(submission, destination, media);
        results.push(result);
        this.recentDestinations.unshift(result);
        this.recentDestinations = this.recentDestinations.slice(0, 30);
        this.current.processed += 1;
      }
    } catch (error) {
      fatal = errorMessage(error);
      if (results.length === 0) {
        results.push({ address: 'media', type: 'recipient', status: 'failed', error: fatal });
      }
    } finally {
      clearInterval(heartbeat);
      this.current = null;
    }

    if (this.leaseLost) {
      this.recordError('Result not reported because the submission lease was lost.');
      return;
    }

    const sent = results.filter((item) => item.status === 'sent').length;
    const failed = results.filter((item) => item.status === 'failed').length;
    const summary = {
      total: Math.max(results.length, destinations.length),
      sent,
      failed,
      skipped: results.filter((item) => item.status === 'skipped').length,
      destinations: results,
    };
    const outcome = sent > 0 ? 'published' : 'failed';
    const error = fatal || (outcome === 'failed' ? results.find((item) => item.error)?.error || 'No destination accepted the advertisement.' : '');

    try {
      await this.client.reportResult(submission.submissionId, {
        workerId: this.workerId,
        outcome,
        error: String(error || '').slice(0, 2000),
        summary,
      });
      this.counts[outcome] += 1;
      this.lastResult = {
        submissionId: submission.submissionId,
        title: submission.title,
        outcome,
        sent,
        failed,
        at: new Date().toISOString(),
      };
      logger.info({ submissionId: submission.submissionId, outcome, sent, failed }, 'submission result reported');
    } catch (reportError) {
      this.recordError(`Could not report the result: ${errorMessage(reportError)}`);
    }
  }

  resultFor(destination) {
    return {
      address: destination.address,
      type: destination.type,
      status: 'failed',
    };
  }

  async deliver(submission, destination, media) {
    // The website payload uses `message` for the advertisement body; the
    // sender renders it as the caption description.
    const ad = {
      title: submission.title,
      description: submission.message,
      contactPhone: submission.contactPhone,
      whatsappNumber: submission.contactPhone,
      websiteUrl: submission.websiteUrl,
      instagramUrl: submission.instagramUrl,
      facebookUrl: submission.facebookUrl,
      otherSocialUrl: submission.otherSocialUrl,
      mediaType: submission.media?.type || null,
      mimeType: submission.media?.mimeType || null,
      includeContactCard: config.distribution.includeContactCard,
    };
    const options = { media };

    for (let attempt = 1; attempt <= config.maxRetries; attempt += 1) {
      if (this.leaseLost || this.stopping) {
        return { ...this.resultFor(destination), status: 'failed', error: 'Processing stopped before this destination was attempted.' };
      }
      try {
        let sent;
        if (destination.type === 'recipient') sent = await this.sender.sendToRecipient(destination.recipient, ad, options);
        else if (destination.type === 'group') sent = await this.sender.sendToGroup(destination.group, ad, options);
        else sent = await this.sender.sendToStatus(config.distribution.recipients.map((phone) => ({ whatsappId: phone })), ad, options);

        const messageId = sent?.key?.id;
        if (!messageId) throw new Error('WhatsApp did not return a message id.');
        return { ...this.resultFor(destination), status: 'sent', messageId };
      } catch (error) {
        const permanent = isPermanentWhatsAppError(error);
        const message = errorMessage(error);
        if (permanent || attempt >= config.maxRetries) {
          return { ...this.resultFor(destination), status: 'failed', error: message.slice(0, 500) };
        }
        const backoff = Math.min(20_000, 1_500 * 2 ** (attempt - 1));
        logger.info({ address: destination.address, attempt, backoff, error: message }, 'retrying destination');
        await sleep(backoff);
      }
    }
    return { ...this.resultFor(destination), status: 'failed', error: 'Destination retries exhausted.' };
  }

  async waitForConnection() {
    const started = Date.now();
    while (!this.leaseLost && !this.stopping && Date.now() - started < config.mediaWaitMs) {
      if (this.connection.isConnected()) return true;
      await sleep(1000);
    }
    return this.connection.isConnected();
  }

  status() {
    return {
      workerId: this.workerId,
      configured: distributionConfigured(),
      destinationCount: this.destinations().length,
      busy: this.busy,
      current: this.current,
      counts: this.counts,
      lastError: this.lastError,
      lastResult: this.lastResult,
      recentErrors: this.recentErrors,
      recentDestinations: this.recentDestinations,
    };
  }

  stop() {
    this.stopping = true;
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }
}
