import 'reflect-metadata';
import JuntosSeFazProvider from '@common/providers/PaymentGatewayProvider/implementation/JuntosSeFazProvider';
import GatewayError from '@common/providers/PaymentGatewayProvider/GatewayError';

/**
 * Contrato real com o sandbox do Juntos Se Faz.
 * Requer JUNTOS_API_TOKEN valido no .env; sem ele, os testes sao ignorados.
 */
const hasToken = !!process.env.JUNTOS_API_TOKEN && process.env.JUNTOS_API_TOKEN !== 'test-token';
const describeSandbox = hasToken ? describe : describe.skip;

describeSandbox('Juntos Se Faz (sandbox real)', () => {
  const gateway = new JuntosSeFazProvider();
  const reference = `e2e-${Date.now()}`;

  it('health check autenticado', async () => {
    const health = await gateway.healthCheck();
    expect(health).toMatchObject({ healthy: true, httpStatus: 200 });
  });

  it.each(['pending', 'approved', 'declined', 'failed'] as const)(
    'cria pagamento PIX com resultado %s',
    async (simulate) => {
      const payment = await gateway.createPayment({
        reference: `${reference}-${simulate}`,
        amountCents: 4990,
        currency: 'BRL',
        method: 'pix',
        simulate,
      });
      expect(payment.gatewayPaymentId).toMatch(/^payments_/);
      expect(payment.status).toBe(simulate);
      expect(payment.pixCode).toContain(payment.gatewayPaymentId);
      expect(payment.call.requestBody).toMatchObject({ amount: 49.9 });
    },
  );

  it('cancela e estorna', async () => {
    const created = await gateway.createPayment({
      reference,
      amountCents: 1000,
      currency: 'BRL',
      method: 'pix',
    });
    expect((await gateway.cancelPayment(created.gatewayPaymentId)).status).toBe('cancelled');
    expect((await gateway.refundPayment(created.gatewayPaymentId)).status).toBe('refunded');
  });

  it('valor invalido e recusado (422 invalid_amount)', async () => {
    await expect(
      gateway.createPayment({ reference, amountCents: 0, currency: 'BRL', method: 'pix' }),
    ).rejects.toMatchObject({ kind: 'rejected', code: 'invalid_amount' } satisfies Partial<GatewayError>);
  });
});
