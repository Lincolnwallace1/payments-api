/**
 * Rate limiter em memoria (token bucket). Usado pelo worker para respeitar o limite do gateway
 * (sandbox Juntos Se Faz: 120 req/min por IP). Com N workers, configure o limite por processo.
 */
class TokenBucket {
  private tokens: number;
  private lastRefill = Date.now();
  private readonly refillPerMs: number;

  constructor(
    ratePerMinute: number,
    private readonly capacity = Math.max(1, Math.ceil(ratePerMinute / 60)),
  ) {
    this.refillPerMs = ratePerMinute / 60_000;
    this.tokens = capacity;
  }

  async acquire(): Promise<void> {
    for (;;) {
      this.refill();
      if (this.tokens >= 1) {
        this.tokens -= 1;
        return;
      }
      const waitMs = Math.ceil((1 - this.tokens) / this.refillPerMs);
      await new Promise((resolve) => setTimeout(resolve, waitMs));
    }
  }

  private refill(): void {
    const now = Date.now();
    this.tokens = Math.min(this.capacity, this.tokens + (now - this.lastRefill) * this.refillPerMs);
    this.lastRefill = now;
  }
}

export default TokenBucket;
