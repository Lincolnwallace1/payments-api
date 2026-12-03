import { signWebhook, verifyWebhookSignature } from '@modules/webhook/domain/WebhookSignature';

const secret = 'a'.repeat(40);
const body = Buffer.from(JSON.stringify({ id: 'evt_1', type: 'payment.approved' }));
const now = Date.now();
const ts = String(Math.floor(now / 1000));

const verify = (overrides: Partial<Parameters<typeof verifyWebhookSignature>[0]>) =>
  verifyWebhookSignature({
    secret,
    signature: signWebhook(secret, ts, body),
    timestamp: ts,
    rawBody: body,
    toleranceSeconds: 300,
    now,
    ...overrides,
  });

describe('WebhookSignature', () => {
  it('aceita assinatura valida', () => {
    expect(verify({})).toBe(true);
  });

  it('rejeita corpo adulterado', () => {
    expect(verify({ rawBody: Buffer.from('{"id":"evt_1","type":"payment.refunded"}') })).toBe(false);
  });

  it('rejeita assinatura com outro segredo', () => {
    expect(verify({ signature: signWebhook('b'.repeat(40), ts, body) })).toBe(false);
  });

  it('rejeita timestamp fora da janela (replay)', () => {
    const old = String(Math.floor(now / 1000) - 301);
    expect(verify({ timestamp: old, signature: signWebhook(secret, old, body) })).toBe(false);
  });

  it('rejeita headers ausentes ou malformados', () => {
    expect(verify({ signature: undefined })).toBe(false);
    expect(verify({ timestamp: undefined })).toBe(false);
    expect(verify({ timestamp: 'abc' })).toBe(false);
    expect(verify({ signature: 'sha256=curta' })).toBe(false);
  });
});
