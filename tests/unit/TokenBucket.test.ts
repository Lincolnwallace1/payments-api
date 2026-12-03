import TokenBucket from '@common/utils/TokenBucket';

describe('TokenBucket', () => {
  it('libera a rajada inicial e depois limita pela taxa', async () => {
    // 600/min = 10/s, capacidade 10
    const bucket = new TokenBucket(600);
    const start = Date.now();
    for (let i = 0; i < 12; i += 1) await bucket.acquire();
    const elapsed = Date.now() - start;
    // 10 imediatos + 2 tokens a 100ms cada
    expect(elapsed).toBeGreaterThanOrEqual(150);
    expect(elapsed).toBeLessThan(600);
  });
});
