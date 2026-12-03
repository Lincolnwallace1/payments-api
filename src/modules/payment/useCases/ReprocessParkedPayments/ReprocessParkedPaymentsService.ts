import { inject, injectable } from 'inversify';
import Config from '@config/index';
import Types from '@common/container/types';
import Logger from '@common/logs';
import GatewayHealthService from '@common/providers/PaymentGatewayProvider/GatewayHealthService';
import { IQueueProvider, Queues } from '@common/providers/QueueProvider/IQueueProvider';
import { IPaymentRepository } from '@modules/payment/repositories/IPaymentRepository';
import PaymentTransitionService from '@modules/payment/services/PaymentTransitionService';
import { PaymentEventSource, PaymentStatus } from '@modules/payment/domain/PaymentStatus';
import type { IProcessPaymentMessage } from '../CreatePayment';

export interface IReprocessResult {
  gatewayHealthy: boolean;
  republished: number;
  expired: number;
}

/**
 * Job periodico (worker): verifica a saude do gateway e, se ele estiver no ar,
 * republica os pagamentos estacionados enquanto ele estava fora.
 * Estacionados ha mais de GATEWAY_PARK_MAX_AGE_MS sao encerrados como failed.
 */
@injectable()
class ReprocessParkedPaymentsService {
  constructor(
    @inject(Types.PaymentRepository) private readonly paymentRepository: IPaymentRepository,
    @inject(Types.QueueProvider) private readonly queue: IQueueProvider,
    @inject(PaymentTransitionService) private readonly transition: PaymentTransitionService,
    @inject(GatewayHealthService) private readonly gatewayHealth: GatewayHealthService,
  ) {}

  public async execute(batchSize = 200): Promise<IReprocessResult> {
    const parked = await this.paymentRepository.findParked(batchSize);
    // sem nada estacionado e circuito fechado: nao gasta sonda no gateway
    if (!parked.length && !this.gatewayHealth.isDown())
      return { gatewayHealthy: true, republished: 0, expired: 0 };

    const health = await this.gatewayHealth.check({ fresh: true });
    const result: IReprocessResult = { gatewayHealthy: health.healthy, republished: 0, expired: 0 };
    const maxAge = Date.now() - Config.gateway.parkMaxAgeMs;

    for (const payment of parked) {
      try {
        if (payment.createdAt.getTime() < maxAge) {
          await this.transition.execute(
            payment,
            PaymentStatus.FAILED,
            { source: PaymentEventSource.SWEEPER, reason: 'parked_max_age_exceeded' },
            { failureCode: 'GATEWAY_UNAVAILABLE_TIMEOUT', processedAt: new Date() },
          );
          result.expired += 1;
          continue;
        }
        if (!health.healthy) continue;

        await this.paymentRepository.update(payment.id, { failureCode: null, failureMessage: null });
        await this.queue.publish<IProcessPaymentMessage>(Queues.PAYMENT_PROCESS, { paymentId: payment.id });
        result.republished += 1;
      } catch (err) {
        Logger.warn('payment_reprocess_failed', { paymentId: payment.id, error: (err as Error).message });
      }
    }

    if (parked.length) Logger.info('parked_payments_job', { parked: parked.length, ...result });
    return result;
  }
}

export default ReprocessParkedPaymentsService;
