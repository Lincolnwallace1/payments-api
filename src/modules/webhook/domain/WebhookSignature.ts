import { createHmac, timingSafeEqual } from 'node:crypto';

export const SIGNATURE_HEADER = 'x-webhook-signature';
export const TIMESTAMP_HEADER = 'x-webhook-timestamp';

// assinatura = "sha256=" + HMAC-SHA256(secret, "<timestamp>.<corpo bruto>")
export const signWebhook = (secret: string, timestamp: string | number, rawBody: string | Buffer): string =>
  `sha256=${createHmac('sha256', secret).update(`${timestamp}.`).update(rawBody).digest('hex')}`;

export const verifyWebhookSignature = (params: {
  secret: string;
  signature: string | undefined;
  timestamp: string | undefined;
  rawBody: Buffer | undefined;
  toleranceSeconds: number;
  now?: number;
}): boolean => {
  const { secret, signature, timestamp, rawBody, toleranceSeconds, now = Date.now() } = params;
  if (!signature || !timestamp || !rawBody || !/^\d{1,12}$/.test(timestamp)) return false;

  // janela de tempo: impede o reenvio (replay) de uma requisicao capturada
  if (Math.abs(now / 1000 - Number(timestamp)) > toleranceSeconds) return false;

  const expected = Buffer.from(signWebhook(secret, timestamp, rawBody));
  const received = Buffer.from(signature);
  // comparacao em tempo constante: evita ataque de timing
  return expected.length === received.length && timingSafeEqual(expected, received);
};
