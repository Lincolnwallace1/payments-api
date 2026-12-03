import { inject, injectable } from 'inversify';
import { EntityManager } from 'typeorm';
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
import { allowedTransitions, canTransition } from '@modules/payment/domain/PaymentStateMachine';
import { PaymentStatus } from '@modules/payment/domain/PaymentStatus';
import Payment from '@modules/payment/infra/typeorm/entities/Payment';

// efeito do status do pagamento sobre o pedido
const ORDER_EFFECT: Partial<Record<PaymentStatus, OrderStatus>> = {
  [PaymentStatus.APPROVED]: OrderStatus.PAID,
  [PaymentStatus.REFUNDED]: OrderStatus.REFUNDED,
};

/**
 * Ponto unico de mudanca de estado do pagamento (API, worker, webhook e jobs passam por aqui):
 * valida a maquina de estados, aplica lock otimista, grava o historico e sincroniza o pedido,
 * tudo na mesma transacao. Com `manager`, participa de uma transacao maior do chamador.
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
    manager?: EntityManager,
  ): Promise<Payment> {
    if (!canTransition(payment.status, to)) {
      throw new AppError({
        ...Errors.PAYMENT_INVALID_TRANSITION,
        detail: `Transicao invalida: ${payment.status} -> ${to} (permitidas: ${allowedTransitions(payment.status).join(', ') || 'nenhuma'})`,
      });
    }

    const apply = async (m: EntityManager) => {
      const result = await this.paymentRepository.transition(payment, to, event, patch, m);
      if (!result) return null;
      const orderStatus = ORDER_EFFECT[to];
      if (orderStatus) await this.orderRepository.updateStatus(payment.orderId, orderStatus, m);
      return result;
    };

    const updated = manager ? await apply(manager) : await this.db.transaction(apply);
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

  /** como `execute`, mas devolve null em conflito/transicao invalida (uso em jobs e no worker) */
  public async tryExecute(...args: Parameters<PaymentTransitionService['execute']>): Promise<Payment | null> {
    try {
      return await this.execute(...args);
    } catch (err) {
      if (err instanceof AppError) {
        Logger.warn('payment_transition_skipped', {
          paymentId: args[0].id,
          from: args[0].status,
          to: args[1],
          code: err.errors[0]?.code,
        });
        return null;
      }
      throw err;
    }
  }
}

export default PaymentTransitionService;
