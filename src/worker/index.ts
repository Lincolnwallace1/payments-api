import 'reflect-metadata';
import Config from '@config/index';
import Logger from '@common/logs';
import AppDataSource from '@common/infra/typeorm';
import AppContainer, { Types } from '@common/container';
import { IDatabaseProvider } from '@common/providers/DatabaseProvider/IDatabaseProvider';
import { IQueueProvider, Queues } from '@common/providers/QueueProvider/IQueueProvider';
import { ProcessPaymentService } from '@modules/payment/useCases/ProcessPayment';
import { RecoverStuckPaymentsService } from '@modules/payment/useCases/RecoverStuckPayments';
import { ReprocessParkedPaymentsService } from '@modules/payment/useCases/ReprocessParkedPayments';
import { ExpirePendingPaymentsService } from '@modules/payment/useCases/ExpirePendingPayments';
import { IProcessPaymentMessage } from '@modules/payment/domain/PaymentMessages';

const bootstrap = async () => {
  await AppDataSource.initialize();
  const queue = AppContainer.get<IQueueProvider>(Types.QueueProvider);
  await queue.connect();
  const db = AppContainer.get<IDatabaseProvider>(Types.DatabaseProvider);

  const processPayment = AppContainer.get(ProcessPaymentService);
  await queue.consume<IProcessPaymentMessage>(
    Queues.PAYMENT_PROCESS,
    async ({ body, requestId }) => {
      Logger.debug('payment_message_received', { paymentId: body.paymentId, requestId });
      await processPayment.execute(body);
    },
    Config.rabbitmq.prefetch,
  );

  /**
   * Jobs periodicos. Cada worker agenda os seus, mas o advisory lock do Postgres garante que
   * apenas um worker execute cada job por vez (sem colisao entre workers).
   */
  const jobs: { name: string; intervalMs: number; run: () => Promise<unknown> }[] = [
    {
      name: 'payments.recover-stuck',
      intervalMs: Config.worker.sweeperIntervalMs,
      run: () => AppContainer.get(RecoverStuckPaymentsService).execute(),
    },
    {
      name: 'payments.reprocess-parked',
      intervalMs: Config.gateway.recoveryIntervalMs,
      run: () => AppContainer.get(ReprocessParkedPaymentsService).execute(),
    },
    {
      name: 'payments.expire-pending',
      intervalMs: Config.payment.expirationCheckIntervalMs,
      run: () => AppContainer.get(ExpirePendingPaymentsService).execute(),
    },
  ];
  const timers = jobs.map((job) =>
    setInterval(() => {
      db.withAdvisoryLock(job.name, job.run).catch((err) =>
        Logger.error('job_failed', { job: job.name, error: (err as Error).message }),
      );
    }, job.intervalMs),
  );

  Logger.info('worker_started', {
    prefetch: Config.rabbitmq.prefetch,
    gatewayRateLimitPerMin: Config.gateway.rateLimitPerMin,
    jobs: jobs.map((j) => `${j.name}@${j.intervalMs}ms`),
  });

  const shutdown = async (signal: string) => {
    Logger.info('worker_shutdown', { signal });
    timers.forEach(clearInterval);
    await queue.close();
    await AppDataSource.destroy().catch(() => undefined);
    process.exit(0);
  };
  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
};

bootstrap().catch((err) => {
  Logger.error('worker_start_failed', { error: (err as Error).message });
  process.exit(1);
});
