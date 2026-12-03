import { inject, injectable } from 'inversify';
import Config from '@config/index';
import Types from '@common/container/types';
import Logger from '@common/logs';
import GatewayHealthService from '@common/providers/PaymentGatewayProvider/GatewayHealthService';
import { IQueueProvider, Queues } from '@common/providers/QueueProvider/IQueueProvider';
import { IPaymentRepository } from '@modules/payment/repositories/IPaymentRepository';
import PaymentTransitionService from '@modules/payment/services/PaymentTransitionService';
import { GatewayOperation, PaymentEventSource, PaymentStatus } from '@modules/payment/domain/PaymentStatus';
import { IProcessPaymentMessage } from '@modules/payment/domain/PaymentMessages';

export interface IReprocessResult {
  gatewayHealthy: boolean;
  republished: number;
  expired: number;
  halfOpen: boolean;
}

const BATCH = 200;

/**
 * Job de recuperacao (um worker por vez, via advisory lock): quando o gateway volta, republica os
 * pagamentos estacionados. A sonda (GET) nao prova que a criacao (POST) funciona, entao enquanto
 * nenhuma cobranca real tiver sucesso recentemente libera so um lote pequeno (half-open);
 * o restante sai na proxima execucao. Estacionados ha mais de GATEWAY_PARK_MAX_AGE_MS viram failed.
 */
@injectable()
class ReprocessParkedPaymentsService {
  constructor(
    @inject(Types.PaymentRepository) private readonly paymentRepository: IPaymentRepository,
    @inject(Types.QueueProvider) private readonly queue: IQueueProvider,
    @inject(PaymentTransitionService) private readonly transition: PaymentTransitionService,
    @inject(GatewayHealthService) private readonly circuit: GatewayHealthService,
  ) {}

  public async execute(): Promise<IReprocessResult> {
    const result: IReprocessResult = { gatewayHealthy: true, republished: 0, expired: 0, halfOpen: false };
    let parked = await this.paymentRepository.findByStatusOlderThan(
      [PaymentStatus.PARKED],
      new Date(),
      BATCH,
    );
    if (!parked.length) return result;

    const maxAge = Date.now() - Config.gateway.parkMaxAgeMs;
    for (const payment of parked.filter((p) => p.createdAt.getTime() < maxAge)) {
      const failed = await this.transition.tryExecute(
        payment,
        PaymentStatus.FAILED,
        { source: PaymentEventSource.SWEEPER, reason: 'parked_max_age_exceeded' },
        { failureCode: 'GATEWAY_UNAVAILABLE_TIMEOUT', processedAt: new Date() },
      );
      if (failed) result.expired += 1;
    }
    parked = parked.filter((p) => p.createdAt.getTime() >= maxAge);

    const health = await this.circuit.check({ fresh: true });
    result.gatewayHealthy = health.healthy;
    if (!health.healthy || !parked.length) return this.log(parked.length, result);

    const since = new Date(Date.now() - 2 * Config.gateway.recoveryIntervalMs);
    const recentCharges = await this.paymentRepository.countSuccessfulAttemptsSince(
      GatewayOperation.CREATE,
      since,
    );
    result.halfOpen = recentCharges === 0;
    const limit = result.halfOpen ? Config.gateway.halfOpenBatch : parked.length;

    for (const payment of parked.slice(0, limit)) {
      const retrying = await this.transition.tryExecute(
        payment,
        PaymentStatus.RETRYING,
        {
          source: PaymentEventSource.SWEEPER,
          reason: result.halfOpen ? 'gateway_recovered_half_open' : 'gateway_recovered',
        },
        { failureCode: null, failureMessage: null, retryCount: 0 },
      );
      if (!retrying) continue;
      // se a publicacao falhar, o sweeper republica pagamentos parados em `retrying`
      await this.queue
        .publish<IProcessPaymentMessage>(Queues.PAYMENT_PROCESS, { paymentId: payment.id })
        .then(() => (result.republished += 1))
        .catch((err) =>
          Logger.warn('payment_reprocess_publish_failed', { paymentId: payment.id, error: err.message }),
        );
    }
    return this.log(parked.length, result);
  }

  private log(parked: number, result: IReprocessResult): IReprocessResult {
    Logger.info('parked_payments_job', { parked, ...result });
    return result;
  }
}

export default ReprocessParkedPaymentsService;
