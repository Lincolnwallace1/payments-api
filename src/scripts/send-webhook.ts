/**
 * Envia um webhook assinado para a API local, simulando o gateway.
 * Uso: pnpm webhook:send <paymentId> <evento> [eventId]
 *   ex.: pnpm webhook:send 7c1f...-uuid payment.approved
 */
import { randomUUID } from 'node:crypto';
import Config from '@config/index';
import { signWebhook } from '@modules/webhook/domain/WebhookSignature';
import { WEBHOOK_EVENT_TYPES } from '@modules/webhook/useCases/ReceiveJuntosWebhook/ReceiveJuntosWebhookSchema';

const [paymentId, type, eventId = `evt_${randomUUID()}`] = process.argv.slice(2);

if (!paymentId || !WEBHOOK_EVENT_TYPES.includes(type as (typeof WEBHOOK_EVENT_TYPES)[number])) {
  process.stderr.write(`Uso: pnpm webhook:send <paymentId> <${WEBHOOK_EVENT_TYPES.join('|')}> [eventId]\n`);
  process.exit(1);
}

(async () => {
  const api = `${Config.api.host}/api/v1`;
  // descobre o id do pagamento no gateway (rota de admin)
  const login = await fetch(`${api}/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email: Config.seed.adminEmail, password: Config.seed.adminPassword }),
  }).then((r) => r.json() as Promise<{ accessToken: string }>);
  const payment = await fetch(`${api}/payments/${paymentId}`, {
    headers: { authorization: `Bearer ${login.accessToken}` },
  }).then((r) => r.json() as Promise<{ gateway?: { paymentId?: string } }>);

  const body = JSON.stringify({
    id: eventId,
    type,
    created_at: new Date().toISOString(),
    data: { id: payment.gateway?.paymentId ?? paymentId, reference: paymentId, status: type.split('.')[1] },
  });
  const timestamp = Math.floor(Date.now() / 1000);

  const res = await fetch(`${api}/webhooks/juntosefaz`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-webhook-timestamp': String(timestamp),
      'x-webhook-signature': signWebhook(Config.webhook.secret, timestamp, body),
    },
    body,
  });
  process.stdout.write(`${res.status} ${await res.text()}\n`);
})();
