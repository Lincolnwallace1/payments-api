import 'reflect-metadata';
import { FakeHttpServer } from '../helpers/FakeHttpServer';
import GatewayError from '@common/providers/PaymentGatewayProvider/GatewayError';

const server = new FakeHttpServer();
const input = {
  reference: 'pay-1',
  amountCents: 3990,
  currency: 'BRL',
  method: 'pix' as const,
  simulate: 'approved' as const,
};

// o provider le a URL da configuracao na importacao: sobe o servidor antes de importar
let provider: import('@common/providers/PaymentGatewayProvider/implementation/JuntosSeFazProvider').default;

beforeAll(async () => {
  process.env.JUNTOS_API_URL = `${await server.start()}/api/v1`;
  const { default: Provider } =
    await import('@common/providers/PaymentGatewayProvider/implementation/JuntosSeFazProvider');
  provider = new Provider();
});
afterAll(() => server.stop());
beforeEach(() => server.requests.splice(0));

const catchError = async (p: Promise<unknown>) => {
  try {
    await p;
  } catch (err) {
    return err as GatewayError;
  }
  throw new Error('era esperado um erro');
};

describe('JuntosSeFazProvider', () => {
  it('cria pagamento convertendo centavos para decimal e enviando o token', async () => {
    server.respond(() => ({
      status: 201,
      body: { id: 'payments_abc', status: 'approved', pix_code: 'PIX_abc' },
    }));

    const result = await provider.createPayment(input);

    const [req] = server.requests;
    expect(req.method).toBe('POST');
    expect(req.url).toBe('/api/v1/payments');
    expect(req.headers.authorization).toBe('Bearer test-token');
    expect(req.body).toMatchObject({
      amount: 39.9,
      currency: 'BRL',
      reference: 'pay-1',
      method: 'pix',
      status: 'approved',
    });
    expect(result).toMatchObject({
      gatewayPaymentId: 'payments_abc',
      status: 'approved',
      pixCode: 'PIX_abc',
    });
    expect(result.call.httpStatus).toBe(201);
  });

  it.each([
    [422, { error: 'invalid_amount' }, 'rejected', 'invalid_amount'],
    [400, { error: 'request_error' }, 'rejected', 'request_error'],
    [401, { error: 'invalid_token' }, 'unavailable', 'invalid_token'],
    [503, { error: 'sandbox_unavailable' }, 'unavailable', 'sandbox_unavailable'],
    [429, undefined, 'retryable', 'HTTP_429'],
    [500, { error: 'request_error' }, 'retryable', 'request_error'],
  ])('HTTP %i -> erro %s', async (status, body, kind, code) => {
    server.respond(() => ({ status, body }));
    const err = await catchError(provider.createPayment(input));
    expect(err).toBeInstanceOf(GatewayError);
    expect(err.kind).toBe(kind);
    expect(err.code).toBe(code);
    expect(err.call.httpStatus).toBe(status);
  });

  it('timeout -> erro retentavel sem status HTTP', async () => {
    server.respond(() => ({ status: 201, body: { id: 'x', status: 'approved' }, delayMs: 1500 }));
    const err = await catchError(provider.createPayment(input));
    expect(err.kind).toBe('retryable');
    expect(err.code).toBe('ECONNABORTED');
    expect(err.call.httpStatus).toBeNull();
  });

  it('gateway inacessivel -> erro retentavel', async () => {
    const { default: Provider } =
      await import('@common/providers/PaymentGatewayProvider/implementation/JuntosSeFazProvider');
    const offline = new Provider();
    (offline as unknown as { http: { defaults: { baseURL: string } } }).http.defaults.baseURL =
      'http://127.0.0.1:9';
    const err = await catchError(offline.createPayment(input));
    expect(err.kind).toBe('retryable');
    expect(err.code).toBe('ECONNREFUSED');
  });

  it('health check: 200 saudavel, 401 indisponivel', async () => {
    server.respond(() => ({ status: 200, body: { data: [] } }));
    expect((await provider.healthCheck()).healthy).toBe(true);
    expect(server.requests[0].url).toBe('/api/v1/payments?reference=healthcheck');

    server.respond(() => ({ status: 401, body: { error: 'invalid_token' } }));
    expect(await provider.healthCheck()).toMatchObject({
      healthy: false,
      httpStatus: 401,
      error: 'invalid_token',
    });
  });

  it('cancel, refund e expire chamam a acao do recurso', async () => {
    server.respond((req) => ({
      status: 200,
      body: {
        id: 'payments_abc',
        status: req.url.endsWith('/cancel')
          ? 'cancelled'
          : req.url.endsWith('/expire')
            ? 'expired'
            : 'refunded',
      },
    }));
    expect((await provider.cancelPayment('payments_abc')).status).toBe('cancelled');
    expect((await provider.refundPayment('payments_abc')).status).toBe('refunded');
    expect((await provider.expirePayment('payments_abc')).status).toBe('expired');
    expect(server.requests.map((r) => r.url)).toEqual([
      '/api/v1/payments/payments_abc/cancel',
      '/api/v1/payments/payments_abc/refund',
      '/api/v1/payments/payments_abc/expire',
    ]);
  });
});
