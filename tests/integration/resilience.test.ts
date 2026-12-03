import { TestContext } from '../helpers/TestContext';
import AppContainer, { Types } from '@common/container';
import AppDataSource from '@common/infra/typeorm';
import { IDatabaseProvider } from '@common/providers/DatabaseProvider/IDatabaseProvider';
import GatewayHealthService from '@common/providers/PaymentGatewayProvider/GatewayHealthService';
import { ReprocessParkedPaymentsService } from '@modules/payment/useCases/ReprocessParkedPayments';
import { RecoverStuckPaymentsService } from '@modules/payment/useCases/RecoverStuckPayments';
import { UserRole } from '@modules/user/infra/typeorm/entities/User';

const ctx = new TestContext();
const WORKERS = 3;

beforeAll(async () => {
  await ctx.start();
  ctx.startWorker(WORKERS);
});
afterAll(() => ctx.stop());
beforeEach(async () => {
  await ctx.reset();
  // o circuito e compartilhado no processo: cada teste comeca com o gateway "no ar"
  AppContainer.get(GatewayHealthService).recordSuccess(1);
});

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const waitFor = async <T>(fn: () => Promise<T | undefined>, timeoutMs = 15000): Promise<T> => {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const value = await fn();
    if (value !== undefined) return value;
    if (Date.now() > deadline) throw new Error('timeout');
    await sleep(100);
  }
};

const countByStatus = async (): Promise<Record<string, number>> => {
  const rows: { status: string; count: string }[] = await AppDataSource.query(
    'SELECT status, count(*) FROM payments GROUP BY status',
  );
  return Object.fromEntries(rows.map((r) => [r.status, Number(r.count)]));
};

/** simula N workers rodando os jobs ao mesmo tempo, como no Compose (cada um com seu timer) */
const runJobsConcurrently = async () => {
  const db = AppContainer.get<IDatabaseProvider>(Types.DatabaseProvider);
  const jobs = [
    ['payments.reprocess-parked', () => AppContainer.get(ReprocessParkedPaymentsService).execute()],
    ['payments.recover-stuck', () => AppContainer.get(RecoverStuckPaymentsService).execute()],
  ] as const;
  await Promise.all(
    Array.from({ length: WORKERS }).flatMap(() => jobs.map(([name, run]) => db.withAdvisoryLock(name, run))),
  );
};

describe('Resiliencia com o gateway fora do ar', () => {
  it('estaciona durante a queda e, com varios workers, reprocessa cobrando cada pagamento uma unica vez', async () => {
    const user = await ctx.createUser();
    const TOTAL = 30;
    ctx.gateway.respond(() => ({ status: 503, body: { error: 'sandbox_unavailable' } }));

    const ids: string[] = [];
    for (let i = 0; i < TOTAL; i += 1) {
      const order = await ctx.createOrder(user.auth);
      ids.push((await ctx.createPayment(user.auth, order.id, 'approved').expect(202)).body.id);
    }
    await waitFor(async () => ((await countByStatus()).parked === TOTAL ? true : undefined));

    // API segue aceitando pagamentos e reporta degradado
    const health = await ctx.http().get('/api/v1/health').expect(200);
    expect(health.body).toMatchObject({ status: 'degraded', checks: { gateway: { status: 'down' } } });

    // gateway ainda fora: nada e republicado
    expect(await AppContainer.get(ReprocessParkedPaymentsService).execute()).toMatchObject({
      gatewayHealthy: false,
      republished: 0,
    });

    // gateway volta (com latencia): jobs rodando em paralelo em 3 "workers" ate esvaziar
    ctx.gateway.requests.splice(0);
    ctx.useDefaultGateway();
    ctx.gateway.withLatency(50);

    await waitFor(async () => {
      await runJobsConcurrently();
      const counts = await countByStatus();
      return counts.approved === TOTAL ? true : undefined;
    }, 30000);

    // criterio principal: cada pagamento cobrado exatamente uma vez
    expect(ctx.gatewayCharges()).toBe(TOTAL);
    const admin = await ctx.createUser(UserRole.ADMIN);
    const detail = await ctx.getPayment(admin.auth, ids[0]);
    expect(detail.events.map((e: { to: string }) => e.to)).toEqual(
      expect.arrayContaining(['parked', 'retrying', 'processing', 'approved']),
    );
  });

  it('half-open: na recuperacao libera primeiro um lote pequeno de pagamentos reais', async () => {
    const user = await ctx.createUser();
    ctx.gateway.respond(() => ({ status: 503, body: { error: 'sandbox_unavailable' } }));
    for (let i = 0; i < 6; i += 1) {
      const order = await ctx.createOrder(user.auth);
      await ctx.createPayment(user.auth, order.id, 'approved').expect(202);
    }
    await waitFor(async () => ((await countByStatus()).parked === 6 ? true : undefined));

    ctx.useDefaultGateway();
    const first = await AppContainer.get(ReprocessParkedPaymentsService).execute();
    expect(first).toMatchObject({ gatewayHealthy: true, halfOpen: true, republished: 2 }); // GATEWAY_HALF_OPEN_BATCH=2
  });

  it('um pagamento que sempre falha nao derruba os demais (circuito por taxa de falhas)', async () => {
    const user = await ctx.createUser();
    const badOrder = await ctx.createOrder(user.auth, 1313);
    ctx.gateway.respond((req) =>
      req.body?.amount === 13.13
        ? { status: 500, body: { error: 'request_error' } }
        : {
            status: 201,
            body: { id: `payments_${Math.random().toString(16).slice(2)}`, status: 'approved' },
          },
    );
    const bad = await ctx.createPayment(user.auth, badOrder.id).expect(202);
    const goodIds: string[] = [];
    for (let i = 0; i < 5; i += 1) {
      const order = await ctx.createOrder(user.auth);
      goodIds.push((await ctx.createPayment(user.auth, order.id).expect(202)).body.id);
    }

    const failed = await ctx.waitForStatus(user.auth, bad.body.id, ['failed'], 15000);
    expect(failed.failure.code).toBe('GATEWAY_RETRIES_EXHAUSTED');
    for (const id of goodIds) await ctx.waitForStatus(user.auth, id, ['approved']);
    expect(AppContainer.get(GatewayHealthService).circuit().state).toBe('closed');
  });

  it('job encerra como failed os pagamentos estacionados ha mais de 24h', async () => {
    const user = await ctx.createUser();
    const order = await ctx.createOrder(user.auth);
    ctx.gateway.respond(() => ({ status: 401, body: { error: 'invalid_token' } }));
    const res = await ctx.createPayment(user.auth, order.id).expect(202);
    await ctx.waitForStatus(user.auth, res.body.id, ['parked']);

    await AppDataSource.query(`UPDATE payments SET created_at = now() - interval '25 hours' WHERE id = $1`, [
      res.body.id,
    ]);
    const result = await AppContainer.get(ReprocessParkedPaymentsService).execute();
    expect(result.expired).toBe(1);
    const payment = await ctx.getPayment(user.auth, res.body.id);
    expect(payment).toMatchObject({ status: 'failed', failure: { code: 'GATEWAY_UNAVAILABLE_TIMEOUT' } });
  });

  it('sweeper recupera pagamento travado em processing sem cobrar de novo quando a cobranca ja existe', async () => {
    const user = await ctx.createUser();
    const order = await ctx.createOrder(user.auth);
    // simula o worker caindo logo depois da resposta do gateway: tentativa registrada, status preso em processing
    ctx.gateway.respond(() => ({ status: 201, body: { id: 'x', status: 'pending' }, delayMs: 60_000 }));
    const res = await ctx.createPayment(user.auth, order.id, 'approved').expect(202);
    await ctx.waitForStatus(user.auth, res.body.id, ['processing']);
    await AppDataSource.query(
      `INSERT INTO gateway_attempts (payment_id, operation, attempt, http_status, duration_ms, response_body)
       VALUES ($1, 'create', 1, 201, 100, $2)`,
      [res.body.id, JSON.stringify({ id: 'payments_ja_cobrado', status: 'approved', pix_code: 'PIX_X' })],
    );
    await AppDataSource.query(
      `UPDATE payments SET updated_at = now() - interval '10 minutes' WHERE id = $1`,
      [res.body.id],
    );
    ctx.useDefaultGateway();
    ctx.gateway.requests.splice(0);

    expect((await AppContainer.get(RecoverStuckPaymentsService).execute()).requeuedFromProcessing).toBe(1);
    const payment = await ctx.waitForStatus(user.auth, res.body.id, ['approved']);
    expect(payment.gateway.paymentId).toBe('payments_ja_cobrado');
    expect(ctx.gatewayCharges()).toBe(0);
  });
});
