import 'reflect-metadata';
import Config from '@config/index';
import Logger from '@common/logs';
import AppDataSource from '@common/infra/typeorm';
import AppContainer, { Types } from '@common/container';
import { IQueueProvider } from '@common/providers/QueueProvider/IQueueProvider';
import { createApp } from './app';

const bootstrap = async () => {
  try {
    await AppDataSource.initialize();
    Logger.info('database_connected');
  } catch (err) {
    Logger.error('database_connection_failed', { error: (err as Error).message });
    process.exit(1);
  }

  const queue = AppContainer.get<IQueueProvider>(Types.QueueProvider);
  try {
    await queue.connect();
  } catch (err) {
    Logger.error('queue_connection_failed', { error: (err as Error).message });
    process.exit(1);
  }

  const app = createApp();
  const server = app.listen(Config.api.port, () => {
    Logger.info('api_started', { port: Config.api.port, docs: `${Config.api.host}/api/v1/docs` });
  });

  const shutdown = (signal: string) => {
    Logger.info('api_shutdown', { signal });
    server.close(async () => {
      await queue.close();
      await AppDataSource.destroy().catch(() => undefined);
      process.exit(0);
    });
  };
  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
};

bootstrap();
