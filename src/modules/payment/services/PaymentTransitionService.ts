import { inject, injectable } from 'inversify';
import Types from '@common/container/types';
import Logger from '@common/logs';
import { AppError, Errors } from '@common/errors';
import { IDatabaseProvider } from '@common/providers/DatabaseProvider/IDatabaseProvider';
import { IOrderRepository } from '@modules/order/repositories/IOrderRepository';
import { OrderStatus } from '@modules/order/infra/typeorm/entities/Order';
import {
  IPaymentEventDTO,
  IPaymentPatch,
  IPaymentRepository,
} from '@modules/payment/repositories/IPaymentRepository';
import { canTransition } from '@modules/payment/domain/PaymentStateMachine';
import { PaymentStatus } from '@modules/payment/domain/PaymentStatus';
import Payment from '@modules/payment/infra/typeorm/entities/Payment';

// efeito do status do pagamento sobre o pedido
const ORDER_EFFECT: Partial<Record<PaymentStatus, OrderStatus>> = {
  [PaymentStatus.APPROVED]: OrderStatus.PAID,
  [PaymentStatus.REFUNDED]: OrderStatus.REFUNDED,
};

/**
 * Ponto unico de mudanca de estado do pagamento (API, worker e webhook passam por aqui):
 * valida a maquina de estados, aplica lock otimista, grava o historico e sincroniza o pedido,
 * tudo na mesma transacao.
 */
@injectable()
class PaymentTransitionService {
  constructor(
    @inject(Types.DatabaseProvider) private readonly db: IDatabaseProvider,
    @inject(Types.PaymentRepository) private readonly paymentRepository: IPaymentRepository,
    @inject(Types.OrderRepository) private readonly orderRepository: IOrderRepository,
  ) {}

  public async execute(
    payment: Payment,
    to: PaymentStatus,
    event: IPaymentEventDTO,
    patch: IPaymentPatch = {},
  ): Promise<Payment> {
    if (!canTransition(payment.status, to)) {
      throw new AppError({
        ...Errors.PAYMENT_INVALID_TRANSITION,
        detail: `Transicao invalida: ${payment.status} -> ${to}`,
      });
    }

    const updated = await this.db.transaction(async (manager) => {
      const result = await this.paymentRepository.transition(payment, to, event, patch, manager);
      if (!result) return null;
      const orderStatus = ORDER_EFFECT[to];
      if (orderStatus) await this.orderRepository.updateStatus(payment.orderId, orderStatus, manager);
      return result;
    });

    if (!updated) throw new AppError(Errors.PAYMENT_CONCURRENT_UPDATE);

    Logger.info('payment_transition', {
      paymentId: payment.id,
      from: payment.status,
      to,
      source: event.source,
      reason: event.reason,
    });
    return updated;
  }
}

export default PaymentTransitionService;
