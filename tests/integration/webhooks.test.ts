import { TestContext } from '../helpers/TestContext';
import { signWebhook } from '@modules/webhook/domain/WebhookSignature';

const ctx = new TestContext();
beforeAll(async () => {
  await ctx.start();
  ctx.startWorker();
});
afterAll(() => ctx.stop());
beforeEach(() => ctx.reset());

const send = (
  payload: object,
  { timestamp = Math.floor(Date.now() / 1000), secret = process.env.WEBHOOK_SECRET! } = {},
) => {
  const body = JSON.stringify(payload);
  return ctx
    .http()
    .post('/api/v1/webhooks/juntosefaz')
    .set('content-type', 'application/json')
    .set('x-webhook-timestamp', String(timestamp))
    .set('x-webhook-signature', signWebhook(secret, timestamp, body))
    .send(body);
};

const pendingPayment = async () => {
  const user = await ctx.createUser();
  const order = await ctx.createOrder(user.auth);
  const res = await ctx.createPayment(user.auth, order.id, 'pending').expect(202);
  const payment = await ctx.waitForStatus(user.auth, res.body.id, ['pending']);
  return { user, order, payment };
};

describe('Webhook Juntos Se Faz', () => {
  it('aprova pagamento pendente, atualiza o pedido e e idempotente', async () => {
    const { user, order, payment } = await pendingPayment();
    const event = {
      id: 'evt_1',
      type: 'payment.approved',
      data: { id: payment.gateway.paymentId, status: 'approved' },
    };

    const first = await send(event).expect(200);
    expect(first.body).toMatchObject({ status: 'processed' });
    const dup = await send(event).expect(200);
    expect(dup.body).toMatchObject({ status: 'duplicate' });

    const after = await ctx.getPayment(user.auth, payment.id);
    expect(after.status).toBe('approved');
    expect(after.events.filter((e: { source: string }) => e.source === 'webhook')).toHaveLength(1);
    const orderAfter = await ctx.http().get(`/api/v1/orders/${order.id}`).set(user.auth).expect(200);
    expect(orderAfter.body.status).toBe('paid');
  });

  it('localiza o pagamento pela referencia quando ainda nao ha id do gateway', async () => {
    const { user, payment } = await pendingPayment();
    const event = {
      id: 'evt_ref',
      type: 'payment.expired',
      data: { id: 'payments_desconhecido', reference: payment.id },
    };
    await send(event).expect(200);
    expect((await ctx.getPayment(user.auth, payment.id)).status).toBe('expired');
  });

  it('ignora eventos incompativeis com o estado atual', async () => {
    const { payment } = await pendingPayment();
    await send({ id: 'evt_a', type: 'payment.approved', data: { id: payment.gateway.paymentId } }).expect(
      200,
    );
    const res = await send({
      id: 'evt_b',
      type: 'payment.declined',
      data: { id: payment.gateway.paymentId },
    }).expect(200);
    expect(res.body).toMatchObject({ status: 'ignored', detail: 'invalid_transition_approved_to_declined' });
  });

  it('ignora pagamento desconhecido', async () => {
    const res = await send({
      id: 'evt_x',
      type: 'payment.approved',
      data: { id: 'payments_nao_existe' },
    }).expect(200);
    expect(res.body).toMatchObject({ status: 'ignored', detail: 'payment_not_found' });
  });

  it('rejeita assinatura invalida, timestamp expirado e payload invalido', async () => {
    const event = { id: 'evt_s', type: 'payment.approved', data: { id: 'p' } };
    await send(event, { secret: 'x'.repeat(40) }).expect(401);
    await send(event, { timestamp: Math.floor(Date.now() / 1000) - 3600 }).expect(401);
    await ctx.http().post('/api/v1/webhooks/juntosefaz').send(event).expect(401);

    const invalid = await send({ id: 'evt_t', type: 'payment.unknown', data: { id: 'p' } }).expect(400);
    expect(invalid.body.errors[0].field).toBe('type');
  });
});
