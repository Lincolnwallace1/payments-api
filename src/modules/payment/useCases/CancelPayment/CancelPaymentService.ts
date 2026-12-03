import { inject, injectable } from 'inversify';
import Types from '@common/container/types';
import { AppError, Errors } from '@common/errors';
import { IPaymentRepository } from '@modules/payment/repositories/IPaymentRepository';
import PaymentTransitionService from '@modules/payment/services/PaymentTransitionService';
import GatewayActionService from '@modules/payment/services/GatewayActionService';
import { canTransition } from '@modules/payment/domain/PaymentStateMachine';
import { GatewayOperation, PaymentEventSource, PaymentStatus } from '@modules/payment/domain/PaymentStatus';
import Payment from '@modules/payment/infra/typeorm/entities/Payment';
import { UserRole } from '@modules/user/infra/typeorm/entities/User';

interface IRequest {
  id: string;
  auth: { userId: string; role: UserRole };
  reason?: string;
}

@injectable()
class CancelPaymentService {
  constructor(
    @inject(Types.PaymentRepository) private readonly paymentRepository: IPaymentRepository,
    @inject(PaymentTransitionService) private readonly transition: PaymentTransitionService,
    @inject(GatewayActionService) private readonly gatewayAction: GatewayActionService,
  ) {}

  public async execute({ id, auth, reason }: IRequest): Promise<Payment> {
    const payment = await this.paymentRepository.findById(id);
    const isAdmin = auth.role === UserRole.ADMIN;
    if (!payment || (!isAdmin && payment.userId !== auth.userId))
      throw new AppError(Errors.PAYMENT_NOT_FOUND);

    // valida antes de chamar o gateway
    if (!canTransition(payment.status, PaymentStatus.CANCELLED)) {
      throw new AppError({
        ...Errors.PAYMENT_INVALID_TRANSITION,
        detail: `Pagamento em '${payment.status}' nao pode ser cancelado`,
      });
    }

    // em `created` o pagamento ainda nao chegou ao gateway: cancela so localmente (o worker vai ignorar)
    let gatewayStatus = payment.gatewayStatus;
    if (payment.gatewayPaymentId) {
      gatewayStatus = (await this.gatewayAction.execute(payment, GatewayOperation.CANCEL)).status;
    }

    return this.transition.execute(
      payment,
      PaymentStatus.CANCELLED,
      {
        source: isAdmin ? PaymentEventSource.ADMIN : PaymentEventSource.API,
        reason: reason ?? 'cancelled_by_user',
      },
      { gatewayStatus, processedAt: new Date() },
    );
  }
}

export default CancelPaymentService;
