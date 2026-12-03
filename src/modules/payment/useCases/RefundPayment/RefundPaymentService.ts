import { inject, injectable } from 'inversify';
import Types from '@common/container/types';
import { AppError, Errors } from '@common/errors';
import { IPaymentRepository } from '@modules/payment/repositories/IPaymentRepository';
import PaymentTransitionService from '@modules/payment/services/PaymentTransitionService';
import GatewayActionService from '@modules/payment/services/GatewayActionService';
import { canTransition } from '@modules/payment/domain/PaymentStateMachine';
import { GatewayOperation, PaymentEventSource, PaymentStatus } from '@modules/payment/domain/PaymentStatus';
import Payment from '@modules/payment/infra/typeorm/entities/Payment';

// estorno total de um pagamento aprovado (somente admin); o pedido passa para `refunded`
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

    if (!canTransition(payment.status, PaymentStatus.REFUNDED) || !payment.gatewayPaymentId) {
      throw new AppError({
        ...Errors.PAYMENT_INVALID_TRANSITION,
        detail: `Somente pagamentos aprovados podem ser estornados (status atual: '${payment.status}')`,
      });
    }

    const result = await this.gatewayAction.execute(payment, GatewayOperation.REFUND);

    return this.transition.execute(
      payment,
      PaymentStatus.REFUNDED,
      { source: PaymentEventSource.ADMIN, reason: reason ?? 'refunded_by_admin' },
      { gatewayStatus: result.status },
    );
  }
}

export default RefundPaymentService;
