import { inject, injectable } from 'inversify';
import Types from '@common/container/types';
import { AppError, Errors } from '@common/errors';
import { IPaymentRepository } from '@modules/payment/repositories/IPaymentRepository';
import PaymentTransitionService from '@modules/payment/services/PaymentTransitionService';
import GatewayActionService from '@modules/payment/services/GatewayActionService';
import { GatewayOperation, PaymentEventSource, PaymentStatus } from '@modules/payment/domain/PaymentStatus';
import Payment from '@modules/payment/infra/typeorm/entities/Payment';
import { UserRole } from '@modules/user/infra/typeorm/entities/User';

interface IRequest {
  id: string;
  auth: { userId: string; role: UserRole };
  reason?: string;
}

// ainda nao confirmados pelo gateway
const NOT_CONFIRMED = [PaymentStatus.CREATED, PaymentStatus.RETRYING, PaymentStatus.PARKED];

/**
 * Cancelamento:
 *  - nunca enviado ao gateway (nenhuma tentativa registrada): cancela localmente;
 *  - enviado com resultado desconhecido: recusa (409), pois o gateway pode ter cobrado;
 *  - pending (PIX gerado): reserva `cancelling`, cancela no gateway e confirma (ou desfaz a reserva).
 */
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

    const source = isAdmin ? PaymentEventSource.ADMIN : PaymentEventSource.API;
    const event = { source, reason: reason ?? 'cancelled_by_user' };

    if (NOT_CONFIRMED.includes(payment.status)) {
      // `attempts` conta envios, mas a fonte da verdade e o log de chamadas ao gateway
      if ((await this.paymentRepository.countAttempts(payment.id, GatewayOperation.CREATE)) > 0) {
        throw new AppError(Errors.PAYMENT_OUTCOME_UNKNOWN);
      }
      // condicional: se o worker assumir o pagamento antes, o cancelamento falha com 409
      return this.transition.execute(payment, PaymentStatus.CANCELLED, event, { processedAt: new Date() });
    }

    if (payment.status === PaymentStatus.CANCELLING) throw new AppError(Errors.PAYMENT_OPERATION_IN_PROGRESS);
    if (payment.status !== PaymentStatus.PENDING) {
      throw new AppError({
        ...Errors.PAYMENT_INVALID_TRANSITION,
        detail: `Pagamento em '${payment.status}' nao pode ser cancelado`,
      });
    }

    // reserva antes de chamar o gateway: uma segunda requisicao simultanea recebe 409
    const reserved = await this.transition.execute(payment, PaymentStatus.CANCELLING, event);
    let gatewayStatus: string;
    try {
      gatewayStatus = (await this.gatewayAction.execute(reserved, GatewayOperation.CANCEL)).status;
    } catch (err) {
      await this.transition.tryExecute(reserved, PaymentStatus.PENDING, {
        source,
        reason: 'cancel_failed_at_gateway',
      });
      throw err;
    }
    // se esta gravacao falhar, o sweeper confirma o cancelamento pela tentativa registrada
    return this.transition.execute(reserved, PaymentStatus.CANCELLED, event, {
      gatewayStatus,
      processedAt: new Date(),
    });
  }
}

export default CancelPaymentService;
