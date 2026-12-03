import { inject, injectable } from 'inversify';
import Types from '@common/container/types';
import { AppError, Errors } from '@common/errors';
import { IPaymentRepository } from '@modules/payment/repositories/IPaymentRepository';
import PaymentTransitionService from '@modules/payment/services/PaymentTransitionService';
import GatewayActionService from '@modules/payment/services/GatewayActionService';
import { GatewayOperation, PaymentEventSource, PaymentStatus } from '@modules/payment/domain/PaymentStatus';
import Payment from '@modules/payment/infra/typeorm/entities/Payment';

/**
 * Estorno total de um pagamento aprovado (somente admin). Reserva `refunding` antes de chamar o
 * gateway, entao requisicoes simultaneas nao geram dois estornos. O pedido passa para `refunded`.
 */
@injectable()
class RefundPaymentService {
  constructor(
    @inject(Types.PaymentRepository) private readonly paymentRepository: IPaymentRepository,
    @inject(PaymentTransitionService) private readonly transition: PaymentTransitionService,
    @inject(GatewayActionService) private readonly gatewayAction: GatewayActionService,
  ) {}

  public async execute({ id, reason }: { id: string; reason?: string }): Promise<Payment> {
    const payment = await this.paymentRepository.findById(id);
    if (!payment) throw new AppError(Errors.PAYMENT_NOT_FOUND);

    if (payment.status === PaymentStatus.REFUNDING) throw new AppError(Errors.PAYMENT_OPERATION_IN_PROGRESS);
    if (payment.status !== PaymentStatus.APPROVED || !payment.gatewayPaymentId) {
      throw new AppError({
        ...Errors.PAYMENT_INVALID_TRANSITION,
        detail: `Somente pagamentos aprovados podem ser estornados (status atual: '${payment.status}')`,
      });
    }

    const event = { source: PaymentEventSource.ADMIN, reason: reason ?? 'refunded_by_admin' };
    const reserved = await this.transition.execute(payment, PaymentStatus.REFUNDING, event);

    let gatewayStatus: string;
    try {
      gatewayStatus = (await this.gatewayAction.execute(reserved, GatewayOperation.REFUND)).status;
    } catch (err) {
      await this.transition.tryExecute(reserved, PaymentStatus.APPROVED, {
        source: PaymentEventSource.ADMIN,
        reason: 'refund_failed_at_gateway',
      });
      throw err;
    }
    // se esta gravacao falhar, o sweeper confirma o estorno pela tentativa registrada
    return this.transition.execute(reserved, PaymentStatus.REFUNDED, event, { gatewayStatus });
  }
}

export default RefundPaymentService;
