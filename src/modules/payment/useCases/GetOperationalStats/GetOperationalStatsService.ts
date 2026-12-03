import { inject, injectable } from 'inversify';
import Types from '@common/container/types';
import GatewayHealthService from '@common/providers/PaymentGatewayProvider/GatewayHealthService';
import { IQueueProvider, IQueueStats } from '@common/providers/QueueProvider/IQueueProvider';
import { IPaymentRepository } from '@modules/payment/repositories/IPaymentRepository';

export interface IOperationalStats {
  payments: { status: string; count: number; oldestAgeSeconds: number | null }[];
  queues: IQueueStats[] | null;
  gateway: { provider: string; circuit: string; consecutiveFailures: number };
  generatedAt: Date;
}

/** visao operacional para monitoramento/alertas: backlog por status, filas (incl. DLQ) e circuito */
@injectable()
class GetOperationalStatsService {
  constructor(
    @inject(Types.PaymentRepository) private readonly paymentRepository: IPaymentRepository,
    @inject(Types.QueueProvider) private readonly queue: IQueueProvider,
    @inject(GatewayHealthService) private readonly circuit: GatewayHealthService,
  ) {}

  public async execute(): Promise<IOperationalStats> {
    const now = Date.now();
    const [statuses, queues] = await Promise.all([
      this.paymentRepository.statsByStatus(),
      this.queue.stats().catch(() => null),
    ]);
    const { state, consecutiveFailures } = this.circuit.circuit();
    return {
      payments: statuses.map((s) => ({
        status: s.status,
        count: s.count,
        oldestAgeSeconds: s.oldestUpdatedAt
          ? Math.round((now - new Date(s.oldestUpdatedAt).getTime()) / 1000)
          : null,
      })),
      queues,
      gateway: { provider: this.circuit.name, circuit: state, consecutiveFailures },
      generatedAt: new Date(now),
    };
  }
}

export default GetOperationalStatsService;
