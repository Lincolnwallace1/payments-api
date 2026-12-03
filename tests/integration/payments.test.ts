import { TestContext } from '../helpers/TestContext';
import { UserRole } from '@modules/user/infra/typeorm/entities/User';

const ctx = new TestContext();
beforeAll(async () => {
  await ctx.start();
  ctx.startWorker();
});
afterAll(() => ctx.stop());
beforeEach(() => ctx.reset());

describe('Pagamentos: fluxo principal', () => {
  it('cria (202), processa no gateway e aprova; o pedido vira paid', async () => {
    const user = await ctx.createUser();
    const order = await ctx.createOrder(user.auth, 4990, 2);

    const res = await ctx.createPayment(user.auth, order.id, 'approved');
    expect(res.status).toBe(202);
    expect(res.headers.location).toBe(`/api/v1/payments/${res.body.id}`);
    expect(res.body).toMatchObject({ status: 'created', amountCents: 9980, method: 'pix' });

    const payment = await ctx.waitForStatus(user.auth, res.body.id, ['approved']);
    expect(payment.gateway.paymentId).toMatch(/^payments_/);
    expect(payment.pix.code).toContain('SIMULATED_PIX');
    expect(payment.events.map((e: { to: string }) => e.to)).toEqual(['created', 'processing', 'approved']);

    // o valor enviado ao gateway veio do pedido, em reais
    const sent = ctx.gateway.requests.find((r) => r.method === 'POST');
    expect(sent?.body).toMatchObject({
      amount: 99.8,
      reference: res.body.id,
      method: 'pix',
      status: 'approved',
    });

    const orderAfter = await ctx.http().get(`/api/v1/orders/${order.id}`).set(user.auth).expect(200);
    expect(orderAfter.body.status).toBe('paid');
  });

  it.each([
    ['pending', 'pending'],
    ['declined', 'declined'],
    ['failed', 'failed'],
  ])('simulate=%s resulta em %s', async (simulate, expected) => {
    const user = await ctx.createUser();
    const order = await ctx.createOrder(user.auth);
    const res = await ctx.createPayment(user.auth, order.id, simulate).expect(202);
    const payment = await ctx.waitForStatus(user.auth, res.body.id, [expected]);
    expect(payment.status).toBe(expected);
  });

  it('gateway recusa os dados (422) -> failed sem novas tentativas', async () => {
    ctx.gateway.respond(() => ({ status: 422, body: { error: 'invalid_amount' } }));
    const user = await ctx.createUser();
    const order = await ctx.createOrder(user.auth);
    const res = await ctx.createPayment(user.auth, order.id).expect(202);

    const payment = await ctx.waitForStatus(user.auth, res.body.id, ['failed']);
    expect(payment.failure.code).toBe('GATEWAY_REJECTED');
    expect(ctx.gateway.requests.filter((r) => r.method === 'POST')).toHaveLength(1);
  });

  it('erro transitorio (500) e retentado e depois aprovado', async () => {
    let calls = 0;
    ctx.gateway.respond((req) => {
      calls += 1;
      return calls === 1
        ? { status: 500, body: { error: 'request_error' } }
        : { status: 201, body: { id: 'payments_retry', status: req.body?.status } };
    });
    const user = await ctx.createUser();
    const order = await ctx.createOrder(user.auth);
    const res = await ctx.createPayment(user.auth, order.id, 'approved').expect(202);

    const payment = await ctx.waitForStatus(user.auth, res.body.id, ['approved']);
    expect(payment.events.map((e: { reason: string }) => e.reason)).toContain('gateway_retry_scheduled');

    const admin = await ctx.createUser(UserRole.ADMIN);
    const detail = await ctx.getPayment(admin.auth, res.body.id);
    expect(detail.gatewayAttempts.map((a: { httpStatus: number }) => a.httpStatus)).toEqual([500, 201]);
  });
});

describe('Pagamentos: idempotencia e regras', () => {
  it('mesma Idempotency-Key retorna o mesmo pagamento; corpo diferente retorna 409', async () => {
    const user = await ctx.createUser();
    const order = await ctx.createOrder(user.auth);

    const first = await ctx.createPayment(user.auth, order.id, 'pending', 'chave-fixa-1').expect(202);
    const replay = await ctx.createPayment(user.auth, order.id, 'pending', 'chave-fixa-1').expect(200);
    expect(replay.headers['idempotent-replayed']).toBe('true');
    expect(replay.body.id).toBe(first.body.id);

    const conflict = await ctx.createPayment(user.auth, order.id, 'approved', 'chave-fixa-1').expect(409);
    expect(conflict.body.errors[0].code).toBe('PAYMENT_IDEMPOTENCY_CONFLICT');
  });

  it('requisicoes concorrentes com a mesma chave criam um unico pagamento', async () => {
    const user = await ctx.createUser();
    const order = await ctx.createOrder(user.auth);

    const results = await Promise.all(
      Array.from({ length: 10 }, () =>
        ctx.createPayment(user.auth, order.id, 'pending', 'chave-concorrente'),
      ),
    );
    const ids = new Set(results.map((r) => r.body.id));
    expect(ids.size).toBe(1);
    expect(results.filter((r) => r.status === 202)).toHaveLength(1);
    expect(results.every((r) => [200, 202].includes(r.status))).toBe(true);
  });

  it('nao permite dois pagamentos ativos para o mesmo pedido (nem sob concorrencia)', async () => {
    const user = await ctx.createUser();
    const order = await ctx.createOrder(user.auth);

    const results = await Promise.all(
      Array.from({ length: 5 }, (_, i) =>
        ctx.createPayment(user.auth, order.id, 'pending', `chave-paralela-${i}`),
      ),
    );
    expect(results.filter((r) => r.status === 202)).toHaveLength(1);
    const rejected = results.filter((r) => r.status === 409);
    expect(rejected).toHaveLength(4);
    expect(rejected[0].body.errors[0].code).toBe('PAYMENT_ALREADY_ACTIVE');
  });

  it('valida header e corpo, e isola pedidos de outros usuarios', async () => {
    const maria = await ctx.createUser();
    const joao = await ctx.createUser();
    const order = await ctx.createOrder(maria.auth);

    const noKey = await ctx
      .http()
      .post('/api/v1/payments')
      .set(maria.auth)
      .send({ orderId: order.id, method: 'pix' });
    expect(noKey.status).toBe(400);
    expect(noKey.body.errors[0].detail).toContain('Idempotency-Key');

    const badMethod = await ctx
      .http()
      .post('/api/v1/payments')
      .set(maria.auth)
      .set('Idempotency-Key', 'chave-12345')
      .send({ orderId: order.id, method: 'boleto' });
    expect(badMethod.status).toBe(400);
    expect(badMethod.body.errors[0].field).toBe('method');

    await ctx.createPayment(joao.auth, order.id).expect(404);
  });

  it('pedido ja pago nao aceita novo pagamento (422)', async () => {
    const user = await ctx.createUser();
    const order = await ctx.createOrder(user.auth);
    const first = await ctx.createPayment(user.auth, order.id, 'approved').expect(202);
    await ctx.waitForStatus(user.auth, first.body.id, ['approved']);

    const res = await ctx.createPayment(user.auth, order.id, 'approved').expect(422);
    expect(res.body.errors[0].code).toBe('ORDER_NOT_PAYABLE');
  });

  it('pedido com pagamento recusado aceita nova tentativa', async () => {
    const user = await ctx.createUser();
    const order = await ctx.createOrder(user.auth);
    const first = await ctx.createPayment(user.auth, order.id, 'declined').expect(202);
    await ctx.waitForStatus(user.auth, first.body.id, ['declined']);
    await ctx.createPayment(user.auth, order.id, 'approved').expect(202);
  });
});

describe('Pagamentos: consulta e historico', () => {
  it('filtra por status, data e isola por usuario; admin ve tudo e as tentativas', async () => {
    const maria = await ctx.createUser();
    const joao = await ctx.createUser();
    const admin = await ctx.createUser(UserRole.ADMIN);

    for (const simulate of ['approved', 'declined']) {
      const order = await ctx.createOrder(maria.auth);
      const res = await ctx.createPayment(maria.auth, order.id, simulate).expect(202);
      await ctx.waitForStatus(maria.auth, res.body.id, [simulate]);
    }
    const joaoOrder = await ctx.createOrder(joao.auth);
    const joaoPayment = await ctx.createPayment(joao.auth, joaoOrder.id, 'pending').expect(202);

    const approved = await ctx.http().get('/api/v1/payments?status=approved').set(maria.auth).expect(200);
    expect(approved.body.metadata.total).toBe(1);
    const both = await ctx
      .http()
      .get('/api/v1/payments?status=approved,declined')
      .set(maria.auth)
      .expect(200);
    expect(both.body.metadata.total).toBe(2);
    const future = await ctx
      .http()
      .get('/api/v1/payments?from=2099-01-01T00:00:00Z')
      .set(maria.auth)
      .expect(200);
    expect(future.body.metadata.total).toBe(0);
    await ctx.http().get('/api/v1/payments?status=invalido').set(maria.auth).expect(400);

    const all = await ctx.http().get('/api/v1/payments').set(admin.auth).expect(200);
    expect(all.body.metadata.total).toBe(3);

    await ctx.http().get(`/api/v1/payments/${joaoPayment.body.id}`).set(maria.auth).expect(404);
    const asCustomer = await ctx.getPayment(joao.auth, joaoPayment.body.id);
    expect(asCustomer).not.toHaveProperty('gatewayAttempts');
  });
});

describe('Pagamentos: cancelamento e estorno', () => {
  it('cancela pagamento pendente no gateway; nao cancela de novo', async () => {
    const user = await ctx.createUser();
    const order = await ctx.createOrder(user.auth);
    const res = await ctx.createPayment(user.auth, order.id, 'pending').expect(202);
    const pending = await ctx.waitForStatus(user.auth, res.body.id, ['pending']);

    const cancelled = await ctx
      .http()
      .post(`/api/v1/payments/${res.body.id}/cancel`)
      .set(user.auth)
      .expect(200);
    expect(cancelled.body.status).toBe('cancelled');
    expect(ctx.gateway.requests.some((r) => r.url.endsWith(`/${pending.gateway.paymentId}/cancel`))).toBe(
      true,
    );

    const again = await ctx.http().post(`/api/v1/payments/${res.body.id}/cancel`).set(user.auth).expect(409);
    expect(again.body.errors[0].code).toBe('PAYMENT_INVALID_TRANSITION');
  });

  it('estorno: somente admin, somente aprovados; pedido vira refunded', async () => {
    const user = await ctx.createUser();
    const admin = await ctx.createUser(UserRole.ADMIN);
    const order = await ctx.createOrder(user.auth);
    const res = await ctx.createPayment(user.auth, order.id, 'approved').expect(202);
    await ctx.waitForStatus(user.auth, res.body.id, ['approved']);

    await ctx.http().post(`/api/v1/payments/${res.body.id}/refund`).set(user.auth).expect(403);
    await ctx.http().post(`/api/v1/payments/${res.body.id}/cancel`).set(user.auth).expect(409);
    const refunded = await ctx
      .http()
      .post(`/api/v1/payments/${res.body.id}/refund`)
      .set(admin.auth)
      .send({ reason: 'cliente solicitou' })
      .expect(200);
    expect(refunded.body.status).toBe('refunded');

    const orderAfter = await ctx.http().get(`/api/v1/orders/${order.id}`).set(user.auth).expect(200);
    expect(orderAfter.body.status).toBe('refunded');
  });

  it('falha do gateway no estorno retorna 502 e nao altera o pagamento', async () => {
    const user = await ctx.createUser();
    const admin = await ctx.createUser(UserRole.ADMIN);
    const order = await ctx.createOrder(user.auth);
    const res = await ctx.createPayment(user.auth, order.id, 'approved').expect(202);
    await ctx.waitForStatus(user.auth, res.body.id, ['approved']);

    ctx.gateway.respond(() => ({ status: 503, body: { error: 'sandbox_unavailable' } }));
    const err = await ctx.http().post(`/api/v1/payments/${res.body.id}/refund`).set(admin.auth).expect(502);
    expect(err.body.errors[0].code).toBe('GATEWAY_UNAVAILABLE');
    expect((await ctx.getPayment(user.auth, res.body.id)).status).toBe('approved');
  });
});
