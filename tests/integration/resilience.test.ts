import { TestContext } from '../helpers/TestContext';
import AppContainer from '@common/container';
import AppDataSource from '@common/infra/typeorm';
import GatewayHealthService from '@common/providers/PaymentGatewayProvider/GatewayHealthService';
import { ReprocessParkedPaymentsService } from '@modules/payment/useCases/ReprocessParkedPayments';
import { RecoverStuckPaymentsService } from '@modules/payment/useCases/RecoverStuckPayments';

const ctx = new TestContext();
beforeAll(async () => {
  await ctx.start();
  ctx.startWorker();
});
afterAll(() => ctx.stop());
beforeEach(async () => {
  await ctx.reset();
  // o estado do circuito e compartilhado no processo: cada teste comeca com o gateway "no ar"
  AppContainer.get(GatewayHealthService).markUp(1);
});

const waitFor = async <T>(fn: () => Promise<T | undefined>, timeoutMs = 10000): Promise<T> => {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const value = await fn();
    if (value !== undefined) return value;
    if (Date.now() > deadline) throw new Error('timeout');
    await new Promise((r) => setTimeout(r, 100));
  }
};

describe('Resiliencia com o gateway fora do ar', () => {
  it('estaciona pagamentos, reporta health degradado e reprocessa quando o gateway volta', async () => {
    const user = await ctx.createUser();
    ctx.gateway.respond(() => ({ status: 503, body: { error: 'sandbox_unavailable' } }));

    const parked = async (id: string) => {
      const p = await ctx.getPayment(user.auth, id);
      return p.status === 'created' && p.failure?.code === 'GATEWAY_UNAVAILABLE' ? p : undefined;
    };

    // 1) primeiro pagamento: gateway responde 503 -> estacionado e circuito aberto
    const orderA = await ctx.createOrder(user.auth);
    const a = await ctx.createPayment(user.auth, orderA.id, 'approved').expect(202);
    await waitFor(() => parked(a.body.id));

    // 2) circuito aberto: o segundo pagamento e estacionado sem chamar o gateway
    const callsBefore = ctx.gateway.requests.length;
    const orderB = await ctx.createOrder(user.auth);
    const b = await ctx.createPayment(user.auth, orderB.id, 'approved').expect(202);
    await waitFor(() => parked(b.body.id));
    expect(ctx.gateway.requests.length).toBe(callsBefore);

    // 3) API continua aceitando pagamentos e reporta health degradado
    const health = await ctx.http().get('/api/v1/health').expect(200);
    expect(health.body).toMatchObject({ status: 'degraded', checks: { gateway: { status: 'down' } } });

    // 4) job com o gateway ainda fora: nada e republicado
    const job = AppContainer.get(ReprocessParkedPaymentsService);
    expect(await job.execute()).toMatchObject({ gatewayHealthy: false, republished: 0 });

    // 5) gateway volta: o job republica e os pagamentos sao aprovados
    ctx.useDefaultGateway();
    expect(await job.execute()).toMatchObject({ gatewayHealthy: true, republished: 2 });
    for (const id of [a.body.id, b.body.id]) {
      const payment = await ctx.waitForStatus(user.auth, id, ['approved']);
      expect(payment.failure).toBeNull();
    }
    const events = (await ctx.getPayment(user.auth, a.body.id)).events.map(
      (e: { reason: string }) => e.reason,
    );
    expect(events).toContain('parked_gateway_unavailable');
  });

  it('job encerra como failed os pagamentos estacionados ha mais de 24h', async () => {
    const user = await ctx.createUser();
    const order = await ctx.createOrder(user.auth);
    ctx.gateway.respond(() => ({ status: 401, body: { error: 'invalid_token' } }));
    const res = await ctx.createPayment(user.auth, order.id).expect(202);
    await waitFor(async () => {
      const p = await ctx.getPayment(user.auth, res.body.id);
      return p.failure?.code === 'GATEWAY_UNAVAILABLE' ? p : undefined;
    });

    await AppDataSource.query(`UPDATE payments SET created_at = now() - interval '25 hours' WHERE id = $1`, [
      res.body.id,
    ]);
    const result = await AppContainer.get(ReprocessParkedPaymentsService).execute();
    expect(result.expired).toBe(1);
    const payment = await ctx.getPayment(user.auth, res.body.id);
    expect(payment).toMatchObject({ status: 'failed', failure: { code: 'GATEWAY_UNAVAILABLE_TIMEOUT' } });
  });

  it('sweeper recupera pagamento travado em processing (worker caiu durante a chamada)', async () => {
    const user = await ctx.createUser();
    const order = await ctx.createOrder(user.auth);
    // simula o worker caindo: o pagamento fica em processing sem mensagem na fila
    ctx.gateway.respond(() => ({ status: 201, body: { id: 'x', status: 'pending' }, delayMs: 60_000 }));
    const res = await ctx.createPayment(user.auth, order.id, 'approved').expect(202);
    await ctx.waitForStatus(user.auth, res.body.id, ['processing']);
    await AppDataSource.query(
      `UPDATE payments SET updated_at = now() - interval '10 minutes' WHERE id = $1`,
      [res.body.id],
    );

    ctx.useDefaultGateway();
    const recovered = await AppContainer.get(RecoverStuckPaymentsService).execute();
    expect(recovered).toBe(1);
    const payment = await ctx.waitForStatus(user.auth, res.body.id, ['approved']);
    expect(payment.events.map((e: { reason: string }) => e.reason)).toContain('stuck_in_processing');
  });
});
