import AppContainer, { Types } from '@common/container';
import { IPaymentGatewayProvider } from '@common/providers/PaymentGatewayProvider/IPaymentGatewayProvider';
import Payment from '@modules/payment/infra/typeorm/entities/Payment';
import PaymentEvent from '@modules/payment/infra/typeorm/entities/PaymentEvent';
import GatewayAttempt from '@modules/payment/infra/typeorm/entities/GatewayAttempt';

const gatewayName = () => AppContainer.get<IPaymentGatewayProvider>(Types.PaymentGatewayProvider).name;

export const toPaymentResponse = (p: Payment) => ({
  id: p.id,
  orderId: p.orderId,
  userId: p.userId,
  status: p.status,
  method: p.method,
  amountCents: p.amountCents,
  currency: p.currency,
  pix: p.pixCode ? { code: p.pixCode } : null,
  gateway: { provider: gatewayName(), paymentId: p.gatewayPaymentId, status: p.gatewayStatus },
  failure: p.failureCode ? { code: p.failureCode, message: p.failureMessage } : null,
  attempts: p.attempts,
  expiresAt: p.expiresAt,
  idempotencyKey: p.idempotencyKey,
  processedAt: p.processedAt,
  createdAt: p.createdAt,
  updatedAt: p.updatedAt,
});

export const toPaymentEventResponse = (e: PaymentEvent) => ({
  from: e.fromStatus,
  to: e.toStatus,
  source: e.source,
  reason: e.reason,
  createdAt: e.createdAt,
});

export const toGatewayAttemptResponse = (a: GatewayAttempt) => ({
  operation: a.operation,
  attempt: a.attempt,
  httpStatus: a.httpStatus,
  errorCode: a.errorCode,
  durationMs: a.durationMs,
  createdAt: a.createdAt,
});
