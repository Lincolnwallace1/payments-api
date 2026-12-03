import 'reflect-metadata';
import Config from '@config/index';
import Logger from '@common/logs';
import AppDataSource from '@common/infra/typeorm';
import AppContainer, { Types } from '@common/container';
import { IQueueProvider, Queues } from '@common/providers/QueueProvider/IQueueProvider';
import { ProcessPaymentService } from '@modules/payment/useCases/ProcessPayment';
import { RecoverStuckPaymentsService } from '@modules/payment/useCases/RecoverStuckPayments';
import { ReprocessParkedPaymentsService } from '@modules/payment/useCases/ReprocessParkedPayments';
import type { IProcessPaymentMessage } from '@modules/payment/useCases/CreatePayment';

const bootstrap = async () => {
  await AppDataSource.initialize();
  const queue = AppContainer.get<IQueueProvider>(Types.QueueProvider);
  await queue.connect();

  const processPayment = AppContainer.get(ProcessPaymentService);
  await queue.consume<IProcessPaymentMessage>(
    Queues.PAYMENT_PROCESS,
    ({ body }) => processPayment.execute(body),
    Config.rabbitmq.prefetch,
  );

  const sweeper = AppContainer.get(RecoverStuckPaymentsService);
  const sweeperTimer = setInterval(() => {
    sweeper.execute().catch((err) => Logger.error('sweeper_failed', { error: err.message }));
  }, Config.worker.sweeperIntervalMs);

  // job: reprocessa pagamentos estacionados quando o gateway volta a responder
  const reprocessParked = AppContainer.get(ReprocessParkedPaymentsService);
  const recoveryTimer = setInterval(() => {
    reprocessParked.execute().catch((err) => Logger.error('parked_job_failed', { error: err.message }));
  }, Config.gateway.recoveryIntervalMs);

  Logger.info('worker_started', {
    prefetch: Config.rabbitmq.prefetch,
    gatewayRateLimitPerMin: Config.gateway.rateLimitPerMin,
    gatewayRecoveryIntervalMs: Config.gateway.recoveryIntervalMs,
  });

  const shutdown = async (signal: string) => {
    Logger.info('worker_shutdown', { signal });
    clearInterval(sweeperTimer);
    clearInterval(recoveryTimer);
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
