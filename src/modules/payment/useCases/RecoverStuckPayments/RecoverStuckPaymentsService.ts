import { inject, injectable } from 'inversify';
import Config from '@config/index';
import Types from '@common/container/types';
import Logger from '@common/logs';
import { IQueueProvider, Queues } from '@common/providers/QueueProvider/IQueueProvider';
import { IPaymentRepository } from '@modules/payment/repositories/IPaymentRepository';
import PaymentTransitionService from '@modules/payment/services/PaymentTransitionService';
import { GatewayOperation, PaymentEventSource, PaymentStatus } from '@modules/payment/domain/PaymentStatus';
import { IProcessPaymentMessage } from '@modules/payment/domain/PaymentMessages';
import Payment from '@modules/payment/infra/typeorm/entities/Payment';

export interface IRecoverResult {
  republished: number;
  requeuedFromProcessing: number;
  reservationsResolved: number;
}

const BATCH = 200;

// reserva presa -> (operacao no gateway, estado se confirmada, estado se nao confirmada)
const RESERVATIONS = {
  [PaymentStatus.CANCELLING]: [GatewayOperation.CANCEL, PaymentStatus.CANCELLED, PaymentStatus.PENDING],
  [PaymentStatus.REFUNDING]: [GatewayOperation.REFUND, PaymentStatus.REFUNDED, PaymentStatus.APPROVED],
} as const;

/**
 * Sweeper (executado por um unico worker por vez, via advisory lock). Nunca escreve fora de uma
 * transicao condicional:
 *  - created/retrying parados: apenas republica (o worker e idempotente);
 *  - processing parado (worker caiu durante a chamada): volta para retrying; o worker reaplica uma
 *    cobranca ja registrada em vez de cobrar de novo;
 *  - cancelling/refunding parados: confirma ou desfaz a reserva conforme o log de chamadas ao gateway.
 */
@injectable()
class RecoverStuckPaymentsService {
  constructor(
    @inject(Types.PaymentRepository) private readonly paymentRepository: IPaymentRepository,
    @inject(Types.QueueProvider) private readonly queue: IQueueProvider,
    @inject(PaymentTransitionService) private readonly transition: PaymentTransitionService,
  ) {}

  public async execute(): Promise<IRecoverResult> {
    const olderThan = new Date(Date.now() - Config.worker.sweeperStuckAfterMs);
    const result: IRecoverResult = { republished: 0, requeuedFromProcessing: 0, reservationsResolved: 0 };

    for (const payment of await this.paymentRepository.findByStatusOlderThan(
      [PaymentStatus.CREATED, PaymentStatus.RETRYING],
      olderThan,
      BATCH,
    )) {
      if (await this.publish(payment)) result.republished += 1;
    }

    for (const payment of await this.paymentRepository.findByStatusOlderThan(
      [PaymentStatus.PROCESSING],
      olderThan,
      BATCH,
    )) {
      const retrying = await this.transition.tryExecute(payment, PaymentStatus.RETRYING, {
        source: PaymentEventSource.SWEEPER,
        reason: 'stuck_in_processing',
      });
      if (retrying && (await this.publish(retrying))) result.requeuedFromProcessing += 1;
    }

    for (const payment of await this.paymentRepository.findByStatusOlderThan(
      [PaymentStatus.CANCELLING, PaymentStatus.REFUNDING],
      olderThan,
      BATCH,
    )) {
      if (await this.resolveReservation(payment)) result.reservationsResolved += 1;
    }

    if (result.republished || result.requeuedFromProcessing || result.reservationsResolved) {
      Logger.info('sweeper_run', { ...result });
    }
    await this.reportDeadLetters();
    return result;
  }

  private async resolveReservation(payment: Payment): Promise<boolean> {
    const [operation, confirmed, rolledBack] = RESERVATIONS[payment.status as keyof typeof RESERVATIONS];
    const success = await this.paymentRepository.findSuccessfulAttempt(payment.id, operation);
    // a reserva comecou em updatedAt: so vale uma chamada bem-sucedida feita depois dela
    const done = !!success && success.createdAt.getTime() >= payment.updatedAt.getTime() - 1000;
    const updated = await this.transition.tryExecute(
      payment,
      done ? confirmed : rolledBack,
      {
        source: PaymentEventSource.SWEEPER,
        reason: done ? 'reservation_confirmed' : 'reservation_rolled_back',
      },
      done ? { gatewayStatus: success!.responseBody?.status ?? confirmed } : {},
    );
    return !!updated;
  }

  private async publish(payment: Payment): Promise<boolean> {
    try {
      await this.queue.publish<IProcessPaymentMessage>(Queues.PAYMENT_PROCESS, { paymentId: payment.id });
      return true;
    } catch (err) {
      Logger.warn('payment_recover_publish_failed', { paymentId: payment.id, error: (err as Error).message });
      return false;
    }
  }

  // mensagens mortas exigem analise: alerta enquanto a DLQ nao estiver vazia
  private async reportDeadLetters(): Promise<void> {
    try {
      const dlq = (await this.queue.stats()).find((q) => q.queue === Queues.PAYMENT_PROCESS_DLQ);
      if (dlq?.messages)
        Logger.error('dead_letter_queue_not_empty', { queue: dlq.queue, messages: dlq.messages });
    } catch {
      // sem conexao com a fila: o health check ja reporta
    }
  }
}

export default RecoverStuckPaymentsService;
