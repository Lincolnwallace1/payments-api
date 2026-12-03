import 'reflect-metadata';
import ProcessPaymentService from '@modules/payment/useCases/ProcessPayment/ProcessPaymentService';
import GatewayHealthService from '@common/providers/PaymentGatewayProvider/GatewayHealthService';
import GatewayError from '@common/providers/PaymentGatewayProvider/GatewayError';
import { PARKED_FAILURE_CODE, PaymentMethod, PaymentStatus } from '@modules/payment/domain/PaymentStatus';
import Payment from '@modules/payment/infra/typeorm/entities/Payment';

const call = { httpStatus: 503, durationMs: 5, requestBody: null, responseBody: null };

const makePayment = (overrides: Partial<Payment> = {}) =>
  Object.assign(new Payment(), {
    id: 'pay-1',
    orderId: 'order-1',
    status: PaymentStatus.CREATED,
    amountCents: 4990,
    currency: 'BRL',
    method: PaymentMethod.PIX,
    attempts: 0,
    version: 1,
    metadata: { simulate: 'approved' },
    ...overrides,
  });

const setup = (payment: Payment | null) => {
  const repo = {
    findById: jest.fn().mockResolvedValue(payment),
    addAttempt: jest.fn().mockResolvedValue(undefined),
    update: jest.fn().mockResolvedValue(undefined),
  };
  const gateway = {
    name: 'fake',
    createPayment: jest.fn(),
    healthCheck: jest.fn(),
    cancelPayment: jest.fn(),
    refundPayment: jest.fn(),
  };
  const queue = { publish: jest.fn().mockResolvedValue(undefined) };
  // transicao "em memoria": aplica o patch e o novo status
  const transition = {
    execute: jest.fn(async (p: Payment, to: PaymentStatus, _event: unknown, patch = {}) =>
      Object.assign(new Payment(), p, patch, { status: to, version: p.version + 1 }),
    ),
  };
  const health = new GatewayHealthService(gateway as never);
  const service = new ProcessPaymentService(
    repo as never,
    gateway as never,
    queue as never,
    transition as never,
    health,
  );
  const transitions = () => transition.execute.mock.calls.map((c) => c[1]);
  return { service, repo, gateway, queue, transition, health, transitions };
};

describe('ProcessPaymentService', () => {
  it('envia ao gateway e aplica o status retornado', async () => {
    const ctx = setup(makePayment());
    ctx.gateway.createPayment.mockResolvedValue({
      gatewayPaymentId: 'payments_1',
      status: 'approved',
      pixCode: 'PIX',
      call: { ...call, httpStatus: 201 },
    });

    await ctx.service.execute({ paymentId: 'pay-1' });

    expect(ctx.gateway.createPayment).toHaveBeenCalledWith(
      expect.objectContaining({ reference: 'pay-1', amountCents: 4990, simulate: 'approved' }),
    );
    expect(ctx.transitions()).toEqual([PaymentStatus.PROCESSING, PaymentStatus.APPROVED]);
    expect(ctx.transition.execute.mock.calls[1][3]).toMatchObject({
      gatewayPaymentId: 'payments_1',
      pixCode: 'PIX',
    });
    expect(ctx.repo.addAttempt).toHaveBeenCalledWith(
      expect.objectContaining({ attempt: 1, errorCode: null }),
    );
  });

  it('ignora mensagens de pagamentos que nao estao em created (idempotencia)', async () => {
    const ctx = setup(makePayment({ status: PaymentStatus.APPROVED }));
    await ctx.service.execute({ paymentId: 'pay-1' });
    expect(ctx.gateway.createPayment).not.toHaveBeenCalled();
    expect(ctx.transition.execute).not.toHaveBeenCalled();
  });

  it('erro de dados (422) -> failed sem retry', async () => {
    const ctx = setup(makePayment());
    ctx.gateway.createPayment.mockRejectedValue(
      new GatewayError('rejected', 'invalid_amount', { ...call, httpStatus: 422 }),
    );
    await ctx.service.execute({ paymentId: 'pay-1' });
    expect(ctx.transitions()).toEqual([PaymentStatus.PROCESSING, PaymentStatus.FAILED]);
    expect(ctx.transition.execute.mock.calls[1][3]).toMatchObject({ failureCode: 'GATEWAY_REJECTED' });
    expect(ctx.queue.publish).not.toHaveBeenCalled();
  });

  it('erro transitorio -> volta para created e republica com backoff', async () => {
    const ctx = setup(makePayment());
    ctx.gateway.createPayment.mockRejectedValue(
      new GatewayError('retryable', 'HTTP_500', { ...call, httpStatus: 500 }),
    );
    await ctx.service.execute({ paymentId: 'pay-1' });
    expect(ctx.transitions()).toEqual([PaymentStatus.PROCESSING, PaymentStatus.CREATED]);
    expect(ctx.queue.publish).toHaveBeenCalledWith(
      'payments.process',
      { paymentId: 'pay-1' },
      { attempt: 2, delayMs: 50 },
    );
  });

  it('tentativas esgotadas -> estaciona o pagamento e abre o circuito', async () => {
    const ctx = setup(makePayment({ attempts: 2 })); // GATEWAY_MAX_ATTEMPTS=3 nos testes
    ctx.gateway.createPayment.mockRejectedValue(
      new GatewayError('retryable', 'ECONNREFUSED', { ...call, httpStatus: null }),
    );
    await ctx.service.execute({ paymentId: 'pay-1' });
    expect(ctx.transitions()).toEqual([PaymentStatus.PROCESSING, PaymentStatus.CREATED]);
    expect(ctx.transition.execute.mock.calls[1][3]).toMatchObject({
      failureCode: PARKED_FAILURE_CODE,
      attempts: 0,
    });
    expect(ctx.queue.publish).not.toHaveBeenCalled();
    expect(ctx.health.isDown()).toBe(true);
  });

  it('credencial invalida (401) -> estaciona sem retry', async () => {
    const ctx = setup(makePayment());
    ctx.gateway.createPayment.mockRejectedValue(
      new GatewayError('unavailable', 'invalid_token', { ...call, httpStatus: 401 }),
    );
    await ctx.service.execute({ paymentId: 'pay-1' });
    expect(ctx.transition.execute.mock.calls[1][3]).toMatchObject({ failureCode: PARKED_FAILURE_CODE });
    expect(ctx.queue.publish).not.toHaveBeenCalled();
  });

  it('circuito aberto -> estaciona sem chamar o gateway nem gastar tentativa', async () => {
    const ctx = setup(makePayment());
    ctx.health.markDown('ECONNREFUSED', null);
    await ctx.service.execute({ paymentId: 'pay-1' });
    expect(ctx.gateway.createPayment).not.toHaveBeenCalled();
    expect(ctx.transition.execute).not.toHaveBeenCalled();
    expect(ctx.repo.update).toHaveBeenCalledWith(
      'pay-1',
      expect.objectContaining({ failureCode: PARKED_FAILURE_CODE }),
    );
  });
});
