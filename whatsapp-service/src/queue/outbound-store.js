import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { logger } from '../logger.js';

const MAX_ENTRIES = 50_000;

export class OutboundStore {
  constructor(dataDir) {
    this.file = path.join(dataDir, 'outbound-messages.json');
    this.entries = new Map();
    this.writeChain = Promise.resolve();
  }

  async load() {
    await mkdir(path.dirname(this.file), { recursive: true });
    try {
      const parsed = JSON.parse(await readFile(this.file, 'utf8'));
      for (const [messageId, value] of Object.entries(parsed)) {
        if (messageId && value?.campaignId && value?.destinationId) {
          this.entries.set(messageId, value);
        }
      }
      logger.info({ entries: this.entries.size }, 'outbound message index loaded');
    } catch (error) {
      if (error?.code !== 'ENOENT') logger.warn({ error: error.message }, 'could not load outbound message index');
    }
  }

  get(messageId) {
    return this.entries.get(messageId) || null;
  }

  async add(messageId, value) {
    this.entries.set(messageId, { ...value, createdAt: new Date().toISOString() });
    if (this.entries.size > MAX_ENTRIES) {
      const oldest = [...this.entries.entries()]
        .sort((a, b) => String(a[1].createdAt).localeCompare(String(b[1].createdAt)))
        .slice(0, this.entries.size - MAX_ENTRIES);
      for (const [key] of oldest) this.entries.delete(key);
    }
    await this.persist();
  }

  async remove(messageId) {
    if (this.entries.delete(messageId)) await this.persist();
  }

  persist() {
    this.writeChain = this.writeChain.then(async () => {
      const temporary = `${this.file}.tmp`;
      await writeFile(temporary, JSON.stringify(Object.fromEntries(this.entries)), 'utf8');
      await rename(temporary, this.file);
    }).catch((error) => {
      logger.error({ error: error.message }, 'could not persist outbound message index');
    });
    return this.writeChain;
  }
}
