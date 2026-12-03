import 'reflect-metadata';
import ProcessPaymentService from '@modules/payment/useCases/ProcessPayment/ProcessPaymentService';
import GatewayHealthService from '@common/providers/PaymentGatewayProvider/GatewayHealthService';
import GatewayError from '@common/providers/PaymentGatewayProvider/GatewayError';
import { PaymentMethod, PaymentStatus } from '@modules/payment/domain/PaymentStatus';
import Payment from '@modules/payment/infra/typeorm/entities/Payment';
import GatewayAttempt from '@modules/payment/infra/typeorm/entities/GatewayAttempt';

const call = { httpStatus: 503, durationMs: 5, requestBody: null, responseBody: null };
const okResult = {
  gatewayPaymentId: 'payments_1',
  status: 'approved',
  pixCode: 'PIX',
  call: { ...call, httpStatus: 201 },
};

const makePayment = (overrides: Partial<Payment> = {}) =>
  Object.assign(new Payment(), {
    id: 'pay-1',
    orderId: 'order-1',
    status: PaymentStatus.CREATED,
    amountCents: 4990,
    currency: 'BRL',
    method: PaymentMethod.PIX,
    attempts: 0,
    retryCount: 0,
    version: 1,
    gatewayPaymentId: null,
    metadata: { simulate: 'approved' },
    ...overrides,
  });

const setup = (payment: Payment | null) => {
  let current = payment;
  const repo = {
    findById: jest.fn(async () => current),
    addAttempt: jest.fn().mockResolvedValue(undefined),
    findSuccessfulAttempt: jest.fn().mockResolvedValue(null),
  };
  const gateway = {
    name: 'fake',
    createPayment: jest.fn(),
    healthCheck: jest.fn(),
    cancelPayment: jest.fn(),
    refundPayment: jest.fn(),
    expirePayment: jest.fn(),
  };
  const queue = { publish: jest.fn().mockResolvedValue(undefined) };
  // transicao "em memoria": aplica o patch e o novo status
  const transition = {
    tryExecute: jest.fn(async (p: Payment, to: PaymentStatus, _event: unknown, patch = {}) => {
      current = Object.assign(new Payment(), p, patch, { status: to, version: p.version + 1 });
      return current;
    }),
  };
  const circuit = new GatewayHealthService(gateway as never);
  const service = new ProcessPaymentService(
    repo as never,
    gateway as never,
    queue as never,
    transition as never,
    circuit,
  );
  const transitions = () => transition.tryExecute.mock.calls.map((c) => c[1]);
  const patchOf = (to: PaymentStatus) => transition.tryExecute.mock.calls.find((c) => c[1] === to)?.[3];
  return { service, repo, gateway, queue, transition, circuit, transitions, patchOf };
};

describe('ProcessPaymentService', () => {
  it('envia ao gateway e aplica o status retornado', async () => {
    const ctx = setup(makePayment());
    ctx.gateway.createPayment.mockResolvedValue(okResult);

    await ctx.service.execute({ paymentId: 'pay-1' });

    expect(ctx.gateway.createPayment).toHaveBeenCalledWith(
      expect.objectContaining({ reference: 'pay-1', amountCents: 4990, simulate: 'approved' }),
    );
    expect(ctx.transitions()).toEqual([PaymentStatus.PROCESSING, PaymentStatus.APPROVED]);
    expect(ctx.patchOf(PaymentStatus.APPROVED)).toMatchObject({
      gatewayPaymentId: 'payments_1',
      pixCode: 'PIX',
    });
    expect(ctx.repo.addAttempt).toHaveBeenCalledWith(
      expect.objectContaining({ attempt: 1, errorCode: null }),
    );
  });

  it('pending recebe a validade do PIX', async () => {
    const ctx = setup(makePayment());
    ctx.gateway.createPayment.mockResolvedValue({ ...okResult, status: 'pending' });
    await ctx.service.execute({ paymentId: 'pay-1' });
    expect(ctx.patchOf(PaymentStatus.PENDING)?.expiresAt).toBeInstanceOf(Date);
  });

  it('ignora mensagens de pagamentos que nao estao em created/retrying (idempotencia)', async () => {
    const ctx = setup(makePayment({ status: PaymentStatus.APPROVED }));
    await ctx.service.execute({ paymentId: 'pay-1' });
    expect(ctx.gateway.createPayment).not.toHaveBeenCalled();
  });

  it('reaplica uma cobranca ja registrada em vez de cobrar de novo', async () => {
    const ctx = setup(makePayment({ status: PaymentStatus.RETRYING, attempts: 1 }));
    ctx.repo.findSuccessfulAttempt.mockResolvedValue(
      Object.assign(new GatewayAttempt(), {
        responseBody: { id: 'payments_old', status: 'approved', pix_code: 'PIX_OLD' },
      }),
    );
    await ctx.service.execute({ paymentId: 'pay-1' });
    expect(ctx.gateway.createPayment).not.toHaveBeenCalled();
    expect(ctx.patchOf(PaymentStatus.APPROVED)).toMatchObject({ gatewayPaymentId: 'payments_old' });
  });

  it('se a gravacao falha apos a cobranca, republica com o resultado embutido', async () => {
    const ctx = setup(makePayment());
    ctx.gateway.createPayment.mockResolvedValue(okResult);
    ctx.transition.tryExecute
      .mockImplementationOnce(async (p: Payment, to: PaymentStatus, _e: unknown, patch = {}) =>
        Object.assign(new Payment(), p, patch, { status: to, version: p.version + 1 }),
      )
      .mockRejectedValueOnce(new Error('connection terminated'));

    await ctx.service.execute({ paymentId: 'pay-1' });

    expect(ctx.queue.publish).toHaveBeenCalledWith(
      'payments.process',
      {
        paymentId: 'pay-1',
        gatewayResult: { gatewayPaymentId: 'payments_1', status: 'approved', pixCode: 'PIX' },
      },
      expect.objectContaining({ delayMs: expect.any(Number) }),
    );
  });

  it('mensagem com resultado embutido aplica sem chamar o gateway', async () => {
    const ctx = setup(makePayment({ status: PaymentStatus.PROCESSING, attempts: 1 }));
    await ctx.service.execute({
      paymentId: 'pay-1',
      gatewayResult: { gatewayPaymentId: 'payments_1', status: 'approved', pixCode: 'PIX' },
    });
    expect(ctx.gateway.createPayment).not.toHaveBeenCalled();
    expect(ctx.transitions()).toEqual([PaymentStatus.APPROVED]);
  });

  it('em conflito de versao recarrega e reconcilia: nunca descarta a resposta', async () => {
    const ctx = setup(makePayment());
    ctx.gateway.createPayment.mockResolvedValue(okResult);
    let calls = 0;
    ctx.transition.tryExecute.mockImplementation(
      async (p: Payment, to: PaymentStatus, _e: unknown, patch = {}) => {
        calls += 1;
        if (calls === 2) return null; // outro processo mexeu no pagamento
        return Object.assign(new Payment(), p, patch, { status: to, version: p.version + 1 });
      },
    );
    ctx.repo.findById
      .mockResolvedValueOnce(makePayment())
      .mockResolvedValueOnce(makePayment({ status: PaymentStatus.RETRYING, version: 5 }));

    await ctx.service.execute({ paymentId: 'pay-1' });

    const last = ctx.transition.tryExecute.mock.calls.at(-1)!;
    expect(last[0]).toMatchObject({ status: PaymentStatus.RETRYING, version: 5 });
    expect(last[1]).toBe(PaymentStatus.APPROVED);
  });

  it('erro de dados (422) -> failed sem retry', async () => {
    const ctx = setup(makePayment());
    ctx.gateway.createPayment.mockRejectedValue(
      new GatewayError('rejected', 'invalid_amount', { ...call, httpStatus: 422 }),
    );
    await ctx.service.execute({ paymentId: 'pay-1' });
    expect(ctx.transitions()).toEqual([PaymentStatus.PROCESSING, PaymentStatus.FAILED]);
    expect(ctx.patchOf(PaymentStatus.FAILED)).toMatchObject({ failureCode: 'GATEWAY_REJECTED' });
    expect(ctx.queue.publish).not.toHaveBeenCalled();
  });

  it('erro transitorio -> retrying e republica com backoff', async () => {
    const ctx = setup(makePayment());
    ctx.gateway.createPayment.mockRejectedValue(
      new GatewayError('retryable', 'HTTP_500', { ...call, httpStatus: 500 }),
    );
    await ctx.service.execute({ paymentId: 'pay-1' });
    expect(ctx.transitions()).toEqual([PaymentStatus.PROCESSING, PaymentStatus.RETRYING]);
    expect(ctx.patchOf(PaymentStatus.RETRYING)).toMatchObject({ retryCount: 1 });
    expect(ctx.queue.publish).toHaveBeenCalledWith(
      'payments.process',
      { paymentId: 'pay-1' },
      { delayMs: 50 },
    );
  });

  it('um pagamento isolado que esgota as tentativas vira failed sem abrir o circuito', async () => {
    const ctx = setup(makePayment({ retryCount: 2, attempts: 2, status: PaymentStatus.RETRYING })); // max=3
    ctx.gateway.createPayment.mockRejectedValue(
      new GatewayError('retryable', 'HTTP_500', { ...call, httpStatus: 500 }),
    );
    await ctx.service.execute({ paymentId: 'pay-1' });
    expect(ctx.transitions()).toEqual([PaymentStatus.PROCESSING, PaymentStatus.FAILED]);
    expect(ctx.patchOf(PaymentStatus.FAILED)).toMatchObject({ failureCode: 'GATEWAY_RETRIES_EXHAUSTED' });
    expect(ctx.circuit.circuit().state).toBe('closed');
  });

  it('credencial invalida (401) -> abre o circuito e estaciona', async () => {
    const ctx = setup(makePayment());
    ctx.gateway.createPayment.mockRejectedValue(
      new GatewayError('unavailable', 'invalid_token', { ...call, httpStatus: 401 }),
    );
    await ctx.service.execute({ paymentId: 'pay-1' });
    expect(ctx.transitions()).toEqual([PaymentStatus.PROCESSING, PaymentStatus.PARKED]);
    expect(ctx.circuit.isOpen()).toBe(true);
    expect(ctx.queue.publish).not.toHaveBeenCalled();
  });

  it('circuito aberto -> estaciona sem chamar o gateway nem gastar tentativa', async () => {
    const ctx = setup(makePayment());
    ctx.circuit.recordFailure('x', 503, { immediate: true });
    await ctx.service.execute({ paymentId: 'pay-1' });
    expect(ctx.gateway.createPayment).not.toHaveBeenCalled();
    expect(ctx.transitions()).toEqual([PaymentStatus.PARKED]);
  });

  it('limite total de tentativas -> failed', async () => {
    const ctx = setup(makePayment({ status: PaymentStatus.RETRYING, attempts: 20 }));
    await ctx.service.execute({ paymentId: 'pay-1' });
    expect(ctx.gateway.createPayment).not.toHaveBeenCalled();
    expect(ctx.patchOf(PaymentStatus.FAILED)).toMatchObject({ failureCode: 'GATEWAY_ATTEMPTS_LIMIT' });
  });
});
