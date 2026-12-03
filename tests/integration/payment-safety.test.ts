/**
 * Garantias de seguranca do fluxo de pagamento em cenarios de falha e concorrencia:
 * nenhuma cobranca duplicada, nenhuma resposta do gateway perdida e operacoes sensiveis protegidas.
 * Sem worker automatico: o processamento e disparado manualmente para controlar a ordem exata dos eventos.
 */
import { TestContext } from '../helpers/TestContext';
import { signWebhook } from '@modules/webhook/domain/WebhookSignature';
import AppContainer from '@common/container';
import AppDataSource from '@common/infra/typeorm';
import Config from '@config/index';
import GatewayHealthService from '@common/providers/PaymentGatewayProvider/GatewayHealthService';
import PaymentTransitionService from '@modules/payment/services/PaymentTransitionService';
import { ProcessPaymentService } from '@modules/payment/useCases/ProcessPayment';
import { RecoverStuckPaymentsService } from '@modules/payment/useCases/RecoverStuckPayments';
import { ExpirePendingPaymentsService } from '@modules/payment/useCases/ExpirePendingPayments';
import { PaymentStatus } from '@modules/payment/domain/PaymentStatus';
import { UserRole } from '@modules/user/infra/typeorm/entities/User';

const ctx = new TestContext();
beforeAll(() => ctx.start());
afterAll(() => ctx.stop());
beforeEach(async () => {
  await ctx.reset();
  AppContainer.get(GatewayHealthService).recordSuccess(1);
});
afterEach(() => jest.restoreAllMocks());

const runWorker = (paymentId: string, gatewayResult?: object) =>
  AppContainer.get(ProcessPaymentService).execute({
    paymentId,
    ...(gatewayResult && { gatewayResult }),
  } as never);

const newPayment = async (simulate = 'approved') => {
  const user = await ctx.createUser();
  const order = await ctx.createOrder(user.auth);
  const res = await ctx.createPayment(user.auth, order.id, simulate).expect(202);
  return { user, order, id: res.body.id as string };
};

const sendWebhook = (payload: object) => {
  const body = JSON.stringify(payload);
  const ts = Math.floor(Date.now() / 1000);
  return ctx
    .http()
    .post('/api/v1/webhooks/juntosefaz')
    .set('content-type', 'application/json')
    .set('x-webhook-timestamp', String(ts))
    .set('x-webhook-signature', signWebhook(Config.webhook.secret, ts, body))
    .send(body);
};

describe('Resposta do gateway preservada quando a gravacao falha', () => {
  it('a resposta segue na fila e e aplicada sem segunda cobranca', async () => {
    const { user, id } = await newPayment();
    const original = PaymentTransitionService.prototype.tryExecute;
    let failed = false;
    jest.spyOn(PaymentTransitionService.prototype, 'tryExecute').mockImplementation(async function (
      this: PaymentTransitionService,
      ...args
    ) {
      if (!failed && args[1] === PaymentStatus.APPROVED) {
        failed = true;
        throw new Error('Connection terminated unexpectedly');
      }
      return original.apply(this, args);
    });
    const publish = jest.spyOn(AppContainer.get(ProcessPaymentService)['queue'], 'publish');

    await runWorker(id);
    const carried = publish.mock.calls.find(
      ([, body]) => (body as { gatewayResult?: unknown }).gatewayResult,
    );
    expect(carried).toBeDefined();
    expect((await ctx.getPayment(user.auth, id)).status).toBe('processing');

    // a mensagem com o resultado embutido e consumida
    await runWorker(id, (carried![1] as { gatewayResult: object }).gatewayResult);
    expect((await ctx.getPayment(user.auth, id)).status).toBe('approved');
    expect(ctx.gatewayCharges()).toBe(1);
  });
});

describe('Webhook de aprovacao durante uma retentativa', () => {
  it('aprova o pagamento em retrying e a retentativa seguinte nao cobra de novo', async () => {
    const { user, id } = await newPayment('pending');
    ctx.gateway.respond(() => ({ status: 500, body: { error: 'request_error' } }));
    await runWorker(id);
    expect((await ctx.getPayment(user.auth, id)).status).toBe('retrying');

    const res = await sendWebhook({
      id: 'evt_retry_approved',
      type: 'payment.approved',
      data: { id: 'payments_desconhecido', reference: id, status: 'approved' },
    }).expect(200);
    expect(res.body.status).toBe('processed');

    ctx.useDefaultGateway();
    await runWorker(id); // a retentativa agendada chega depois
    const payment = await ctx.getPayment(user.auth, id);
    expect(payment.status).toBe('approved');
    expect(ctx.gatewayCharges()).toBe(1); // apenas a tentativa que falhou com 500
  });

  it('aprovacao de um pagamento ja encerrado gera alerta de estorno, nao ruido', async () => {
    const { user, id } = await newPayment('declined');
    await runWorker(id);
    expect((await ctx.getPayment(user.auth, id)).status).toBe('declined');
    const res = await sendWebhook({
      id: 'evt_late',
      type: 'payment.approved',
      data: { id: 'x', reference: id },
    }).expect(200);
    expect(res.body).toMatchObject({ status: 'ignored', detail: 'requires_refund_declined' });
  });
});

describe('Webhook processado em uma unica transacao', () => {
  it('a falha desfaz o registro do evento e o reenvio e processado', async () => {
    const { user, id } = await newPayment('pending');
    await runWorker(id);
    const pending = await ctx.getPayment(user.auth, id);
    const event = { id: 'evt_crash', type: 'payment.approved', data: { id: pending.gateway.paymentId } };

    jest
      .spyOn(PaymentTransitionService.prototype, 'execute')
      .mockRejectedValueOnce(new Error('server closed the connection'));
    await sendWebhook(event).expect(500);
    const [{ count }] = await AppDataSource.query(
      `SELECT count(*) FROM webhook_events WHERE event_id = 'evt_crash'`,
    );
    expect(Number(count)).toBe(0);

    jest.restoreAllMocks();
    expect((await sendWebhook(event).expect(200)).body.status).toBe('processed');
    expect((await ctx.getPayment(user.auth, id)).status).toBe('approved');
  });
});

describe('Cancelamento seguro com resultado ainda desconhecido', () => {
  it('recusa cancelar algo ja enviado ao gateway com resultado incerto', async () => {
    const { user, id } = await newPayment();
    ctx.gateway.respond(() => ({ status: 500, body: { error: 'request_error' } }));
    await runWorker(id); // retrying: o gateway pode ter cobrado
    const res = await ctx.http().post(`/api/v1/payments/${id}/cancel`).set(user.auth).expect(409);
    expect(res.body.errors[0].code).toBe('PAYMENT_OUTCOME_UNKNOWN');
  });

  it('cancela localmente quando nunca houve envio', async () => {
    const { user, id } = await newPayment();
    const res = await ctx.http().post(`/api/v1/payments/${id}/cancel`).set(user.auth).expect(200);
    expect(res.body.status).toBe('cancelled');
    await runWorker(id); // mensagem que ja estava na fila
    expect(ctx.gatewayCharges()).toBe(0);
  });
});

describe('Estorno com reserva (sem estorno duplicado)', () => {
  it('somente um estorno chega ao gateway', async () => {
    const { id } = await newPayment();
    await runWorker(id);
    const admin = await ctx.createUser(UserRole.ADMIN);
    ctx.gateway.withLatency(200);

    const results = await Promise.all(
      [1, 2, 3].map(() => ctx.http().post(`/api/v1/payments/${id}/refund`).set(admin.auth)),
    );
    expect(results.map((r) => r.status).sort()).toEqual([200, 409, 409]);
    expect(ctx.gatewayCalls('/refund')).toBe(1);
  });

  it('estorno confirmado no gateway mas nao gravado e concluido pelo sweeper', async () => {
    const { id } = await newPayment();
    await runWorker(id);
    const admin = await ctx.createUser(UserRole.ADMIN);
    const original = PaymentTransitionService.prototype.execute;
    jest.spyOn(PaymentTransitionService.prototype, 'execute').mockImplementation(async function (
      this: PaymentTransitionService,
      ...args
    ) {
      if (args[1] === PaymentStatus.REFUNDED) throw new Error('Connection terminated');
      return original.apply(this, args);
    });
    await ctx.http().post(`/api/v1/payments/${id}/refund`).set(admin.auth).expect(500);
    jest.restoreAllMocks();
    expect((await ctx.getPayment(admin.auth, id)).status).toBe('refunding');

    // outra tentativa nao gera segundo estorno
    await ctx.http().post(`/api/v1/payments/${id}/refund`).set(admin.auth).expect(409);

    await AppDataSource.query(
      `UPDATE payments SET updated_at = now() - interval '10 minutes' WHERE id = $1`,
      [id],
    );
    await AppDataSource.query(`UPDATE gateway_attempts SET created_at = now() WHERE payment_id = $1`, [id]);
    expect((await AppContainer.get(RecoverStuckPaymentsService).execute()).reservationsResolved).toBe(1);
    expect((await ctx.getPayment(admin.auth, id)).status).toBe('refunded');
    expect(ctx.gatewayCalls('/refund')).toBe(1);
  });

  it('falha do gateway desfaz a reserva', async () => {
    const { id } = await newPayment();
    await runWorker(id);
    const admin = await ctx.createUser(UserRole.ADMIN);
    ctx.gateway.respond(() => ({ status: 503, body: { error: 'sandbox_unavailable' } }));
    await ctx.http().post(`/api/v1/payments/${id}/refund`).set(admin.auth).expect(502);
    expect((await ctx.getPayment(admin.auth, id)).status).toBe('approved');
  });
});

describe('Simulacao de resultado restrita ao ambiente de testes', () => {
  it('recusa `simulate` quando a simulacao nao esta habilitada', async () => {
    Config.gateway.simulationEnabled = false;
    try {
      const user = await ctx.createUser();
      const order = await ctx.createOrder(user.auth);
      const res = await ctx.createPayment(user.auth, order.id, 'approved').expect(422);
      expect(res.body.errors[0].code).toBe('PAYMENT_SIMULATION_DISABLED');
      await ctx.createPayment(user.auth, order.id).expect(202);
    } finally {
      Config.gateway.simulationEnabled = true;
    }
  });
});

describe('Limite de tentativas de login por IP e por conta', () => {
  it('trocar o X-Forwarded-For nao burla o limite e cada conta tem limite proprio', async () => {
    Config.env = 'development'; // o rate limit e desligado no ambiente de testes
    try {
      const statuses: number[] = [];
      for (let i = 0; i < 25; i += 1) {
        const res = await ctx
          .http()
          .post('/api/v1/auth/login')
          .set('X-Forwarded-For', `10.0.0.${i}`)
          .send({ email: `alvo${i % 3}@test.com`, password: 'senhaerrada1' });
        statuses.push(res.status);
      }
      expect(statuses.filter((s) => s === 429).length).toBeGreaterThan(0);

      // limite por conta: 5 falhas
      const conta: number[] = [];
      for (let i = 0; i < 7; i += 1) {
        conta.push(
          (
            await ctx
              .http()
              .post('/api/v1/auth/login')
              .send({ email: 'unica@test.com', password: 'x1234567' })
          ).status,
        );
      }
      expect(conta.at(-1)).toBe(429);
    } finally {
      Config.env = 'test';
    }
  });
});

describe('Expiracao de PIX vencido', () => {
  it('job expira pagamentos pending vencidos e libera o pedido', async () => {
    const { user, order, id } = await newPayment('pending');
    await runWorker(id);
    const pending = await ctx.getPayment(user.auth, id);
    expect(pending.expiresAt).toBeTruthy();

    await AppDataSource.query(`UPDATE payments SET expires_at = now() - interval '1 minute' WHERE id = $1`, [
      id,
    ]);
    expect(await AppContainer.get(ExpirePendingPaymentsService).execute()).toBe(1);
    expect((await ctx.getPayment(user.auth, id)).status).toBe('expired');
    expect(ctx.gatewayCalls('/expire')).toBe(1);
    await ctx.createPayment(user.auth, order.id).expect(202);
  });
});

describe('Limite de valor por pedido', () => {
  it('pedido acima do limite retorna 422 (nao 500)', async () => {
    const user = await ctx.createUser();
    const product = await ctx.createProduct(100_000_000);
    const res = await ctx
      .http()
      .post('/api/v1/orders')
      .set(user.auth)
      .send({ items: [{ productId: product.id, quantity: 22 }] })
      .expect(422);
    expect(res.body.errors[0].code).toBe('ORDER_TOTAL_TOO_LARGE');
  });
});

describe('Visao operacional para monitoramento', () => {
  it('admin consulta backlog por status, filas e circuito', async () => {
    const { id } = await newPayment();
    await runWorker(id);
    const admin = await ctx.createUser(UserRole.ADMIN);
    const customer = await ctx.createUser();
    await ctx.http().get('/api/v1/ops/stats').set(customer.auth).expect(403);
    const res = await ctx.http().get('/api/v1/ops/stats').set(admin.auth).expect(200);
    expect(res.body.payments).toEqual(
      expect.arrayContaining([expect.objectContaining({ status: 'approved', count: 1 })]),
    );
    expect(res.body.queues.map((q: { queue: string }) => q.queue)).toEqual([
      'payments.process',
      'payments.process.dlq',
    ]);
    expect(res.body.gateway.circuit).toBe('closed');
  });
});
