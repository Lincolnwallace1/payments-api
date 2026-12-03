import { createHash } from 'node:crypto';
import { z } from 'zod';
import { inject, injectable } from 'inversify';
import Types from '@common/container/types';
import Logger from '@common/logs';
import { AppError, Errors } from '@common/errors';
import { isUniqueViolation } from '@common/infra/typeorm/isUniqueViolation';
import { IDatabaseProvider } from '@common/providers/DatabaseProvider/IDatabaseProvider';
import { IQueueProvider, Queues } from '@common/providers/QueueProvider/IQueueProvider';
import { IOrderRepository } from '@modules/order/repositories/IOrderRepository';
import { OrderStatus } from '@modules/order/infra/typeorm/entities/Order';
import { IPaymentRepository } from '@modules/payment/repositories/IPaymentRepository';
import { PaymentEventSource } from '@modules/payment/domain/PaymentStatus';
import Payment from '@modules/payment/infra/typeorm/entities/Payment';
import { CreatePaymentSchema } from './CreatePaymentSchema';

interface IRequest {
  userId: string;
  idempotencyKey: string;
  data: z.infer<typeof CreatePaymentSchema>;
}

export interface ICreatePaymentResult {
  payment: Payment;
  replayed: boolean; // true quando a mesma Idempotency-Key ja tinha sido processada
}

export interface IProcessPaymentMessage {
  paymentId: string;
}

@injectable()
class CreatePaymentService {
  constructor(
    @inject(Types.DatabaseProvider) private readonly db: IDatabaseProvider,
    @inject(Types.OrderRepository) private readonly orderRepository: IOrderRepository,
    @inject(Types.PaymentRepository) private readonly paymentRepository: IPaymentRepository,
    @inject(Types.QueueProvider) private readonly queue: IQueueProvider,
  ) {}

  public async execute({ userId, idempotencyKey, data }: IRequest): Promise<ICreatePaymentResult> {
    const requestHash = createHash('sha256')
      .update(JSON.stringify([data.orderId, data.method, data.simulate ?? null]))
      .digest('hex');

    const existing = await this.replay(userId, idempotencyKey, requestHash);
    if (existing) return existing;

    let payment: Payment;
    try {
      payment = await this.db.transaction(async (manager) => {
        // lock no pedido: pedidos simultaneos para o mesmo pedido sao serializados
        const order = await this.orderRepository.findById(data.orderId, { manager, lock: true });
        if (!order || order.userId !== userId) throw new AppError(Errors.ORDER_NOT_FOUND);
        if (order.status !== OrderStatus.PENDING_PAYMENT) throw new AppError(Errors.ORDER_NOT_PAYABLE);

        return this.paymentRepository.create(
          {
            orderId: order.id,
            userId,
            amountCents: order.totalCents, // valor sempre vem do pedido, nunca do cliente
            currency: order.currency,
            method: data.method,
            idempotencyKey,
            requestHash,
            metadata: data.simulate ? { simulate: data.simulate } : {},
          },
          { source: PaymentEventSource.API, reason: 'payment_requested' },
          manager,
        );
      });
    } catch (err) {
      // corrida: duas requisicoes com a mesma chave ao mesmo tempo
      if (isUniqueViolation(err, 'uq_payments_user_idempotency_key')) {
        const replayed = await this.replay(userId, idempotencyKey, requestHash);
        if (replayed) return replayed;
      }
      if (isUniqueViolation(err, 'uq_payments_active_per_order'))
        throw new AppError(Errors.PAYMENT_ALREADY_ACTIVE);
      throw err;
    }

    // publicado apos o commit; se falhar, o sweeper do worker republica pagamentos parados em `created`
    await this.queue
      .publish<IProcessPaymentMessage>(Queues.PAYMENT_PROCESS, { paymentId: payment.id })
      .catch((err) => Logger.warn('payment_publish_failed', { paymentId: payment.id, error: err.message }));

    return { payment, replayed: false };
  }

  private async replay(
    userId: string,
    key: string,
    requestHash: string,
  ): Promise<ICreatePaymentResult | null> {
    const existing = await this.paymentRepository.findByIdempotencyKey(userId, key);
    if (!existing) return null;
    if (existing.requestHash !== requestHash) throw new AppError(Errors.PAYMENT_IDEMPOTENCY_CONFLICT);
    return { payment: existing, replayed: true };
  }
}

export default CreatePaymentService;
