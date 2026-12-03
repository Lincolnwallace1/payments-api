import 'reflect-metadata';
import GatewayHealthService from '@common/providers/PaymentGatewayProvider/GatewayHealthService';
import Config from '@config/index';

const fakeGateway = (healthy = true) => ({
  name: 'fake',
  healthCheck: jest.fn(async () => ({
    healthy,
    latencyMs: 1,
    httpStatus: healthy ? 200 : 503,
    error: null,
    checkedAt: new Date(),
  })),
  createPayment: jest.fn(),
  cancelPayment: jest.fn(),
  refundPayment: jest.fn(),
  expirePayment: jest.fn(),
});

describe('GatewayHealthService (circuit breaker)', () => {
  it('falhas consecutivas abaixo do limite nao abrem o circuito; um sucesso zera o contador', () => {
    const cb = new GatewayHealthService(fakeGateway() as never);
    for (let i = 0; i < Config.gateway.circuitFailureThreshold - 1; i += 1) cb.recordFailure('HTTP_500', 500);
    expect(cb.circuit().state).toBe('closed');
    cb.recordSuccess(10);
    expect(cb.circuit().consecutiveFailures).toBe(0);
  });

  it('abre ao atingir o limite de falhas e bloqueia novas chamadas', () => {
    const cb = new GatewayHealthService(fakeGateway() as never);
    for (let i = 0; i < Config.gateway.circuitFailureThreshold; i += 1) cb.recordFailure('HTTP_500', 500);
    expect(cb.isOpen()).toBe(true);
    expect(cb.allowRequest()).toBe(false);
  });

  it('401/503 abrem o circuito imediatamente', () => {
    const cb = new GatewayHealthService(fakeGateway() as never);
    cb.recordFailure('invalid_token', 401, { immediate: true });
    expect(cb.isOpen()).toBe(true);
  });

  it('sonda saudavel leva a half_open: uma chamada de teste por vez; sucesso fecha', async () => {
    const cb = new GatewayHealthService(fakeGateway(true) as never);
    cb.recordFailure('sandbox_unavailable', 503, { immediate: true });
    await cb.check({ fresh: true });
    expect(cb.circuit().state).toBe('half_open');
    expect(cb.allowRequest()).toBe(true);
    expect(cb.allowRequest()).toBe(false); // segunda chamada espera o resultado do teste
    cb.recordSuccess(10);
    expect(cb.circuit().state).toBe('closed');
    expect(cb.allowRequest()).toBe(true);
  });

  it('falha na chamada de teste reabre o circuito', async () => {
    const cb = new GatewayHealthService(fakeGateway(true) as never);
    cb.recordFailure('x', 503, { immediate: true });
    await cb.check({ fresh: true });
    cb.allowRequest();
    cb.recordFailure('HTTP_500', 500);
    expect(cb.isOpen()).toBe(true);
  });

  it('apos o cooldown passa sozinho para half_open', () => {
    const cb = new GatewayHealthService(fakeGateway() as never);
    cb.recordFailure('x', 503, { immediate: true });
    const now = Date.now();
    jest.spyOn(Date, 'now').mockReturnValue(now + Config.gateway.circuitCooldownMs + 1);
    expect(cb.circuit().state).toBe('half_open');
    jest.restoreAllMocks();
  });
});
