import { inject, injectable } from 'inversify';
import Logger from '@common/logs';
import Types from '@common/container/types';
import { IPaymentRepository } from '@modules/payment/repositories/IPaymentRepository';
import PaymentTransitionService from '@modules/payment/services/PaymentTransitionService';
import GatewayActionService from '@modules/payment/services/GatewayActionService';
import { GatewayOperation, PaymentEventSource, PaymentStatus } from '@modules/payment/domain/PaymentStatus';

const BATCH = 100;

/**
 * Expira PIX vencidos (pending com expires_at no passado): informa o gateway e libera o pedido
 * para um novo pagamento. Se o gateway falhar, o pagamento fica para a proxima execucao.
 */
@injectable()
class ExpirePendingPaymentsService {
  constructor(
    @inject(Types.PaymentRepository) private readonly paymentRepository: IPaymentRepository,
    @inject(PaymentTransitionService) private readonly transition: PaymentTransitionService,
    @inject(GatewayActionService) private readonly gatewayAction: GatewayActionService,
  ) {}

  public async execute(now = new Date()): Promise<number> {
    let expired = 0;
    for (const payment of await this.paymentRepository.findExpiredPending(now, BATCH)) {
      try {
        const result = await this.gatewayAction.execute(payment, GatewayOperation.EXPIRE);
        const updated = await this.transition.tryExecute(
          payment,
          PaymentStatus.EXPIRED,
          { source: PaymentEventSource.SWEEPER, reason: 'pix_expired' },
          { gatewayStatus: result.status, processedAt: new Date() },
        );
        if (updated) expired += 1;
      } catch (err) {
        Logger.warn('payment_expire_failed', { paymentId: payment.id, error: (err as Error).message });
      }
    }
    if (expired) Logger.info('pending_payments_expired', { count: expired });
    return expired;
  }
}

export default ExpirePendingPaymentsService;
