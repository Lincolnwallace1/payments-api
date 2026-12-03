import { inject, injectable } from 'inversify';
import Config from '@config/index';
import Types from '@common/container/types';
import Logger from '@common/logs';
import { IQueueProvider, Queues } from '@common/providers/QueueProvider/IQueueProvider';
import { IPaymentRepository } from '@modules/payment/repositories/IPaymentRepository';
import PaymentTransitionService from '@modules/payment/services/PaymentTransitionService';
import { PaymentEventSource, PaymentStatus } from '@modules/payment/domain/PaymentStatus';
import type { IProcessPaymentMessage } from '../CreatePayment';

/**
 * Sweeper: recupera pagamentos parados.
 *  - created ha muito tempo: a publicacao na fila falhou apos o commit -> republica
 *  - processing ha muito tempo: o worker caiu durante a chamada ao gateway -> volta para created e republica
 */
@injectable()
class RecoverStuckPaymentsService {
  constructor(
    @inject(Types.PaymentRepository) private readonly paymentRepository: IPaymentRepository,
    @inject(Types.QueueProvider) private readonly queue: IQueueProvider,
    @inject(PaymentTransitionService) private readonly transition: PaymentTransitionService,
  ) {}

  public async execute(): Promise<number> {
    const olderThan = new Date(Date.now() - Config.worker.sweeperStuckAfterMs);
    const stuck = await this.paymentRepository.findStuck(
      [PaymentStatus.CREATED, PaymentStatus.PROCESSING],
      olderThan,
      100,
    );

    let recovered = 0;
    for (const payment of stuck) {
      try {
        if (payment.status === PaymentStatus.PROCESSING) {
          await this.transition.execute(payment, PaymentStatus.CREATED, {
            source: PaymentEventSource.SWEEPER,
            reason: 'stuck_in_processing',
          });
        } else {
          // toca updated_at para nao republicar no proximo ciclo antes do worker consumir
          await this.paymentRepository.update(payment.id, { attempts: payment.attempts });
        }
        await this.queue.publish<IProcessPaymentMessage>(Queues.PAYMENT_PROCESS, { paymentId: payment.id });
        recovered += 1;
      } catch (err) {
        Logger.warn('payment_recover_failed', { paymentId: payment.id, error: (err as Error).message });
      }
    }
    if (recovered) Logger.info('payments_recovered', { count: recovered });
    return recovered;
  }
}

export default RecoverStuckPaymentsService;
