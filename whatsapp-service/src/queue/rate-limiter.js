export class RateLimiter {
  constructor(intervalMs) {
    this.intervalMs = intervalMs;
    this.nextAt = 0;
  }

  async wait(shouldAbort = () => false) {
    while (Date.now() < this.nextAt) {
      if (shouldAbort()) return false;
      await new Promise((resolve) => setTimeout(resolve, Math.min(250, this.nextAt - Date.now())));
    }
    this.nextAt = Date.now() + this.intervalMs;
    return true;
  }
}
