import 'reflect-metadata';
import Config from '@config/index';
import Logger from '@common/logs';
import AppDataSource from '@common/infra/typeorm';
import { createApp } from './app';

const bootstrap = async () => {
  try {
    await AppDataSource.initialize();
    Logger.info('database_connected');
  } catch (err) {
    Logger.error('database_connection_failed', { error: (err as Error).message });
    process.exit(1);
  }

  const app = createApp();
  const server = app.listen(Config.api.port, () => {
    Logger.info('api_started', { port: Config.api.port, docs: `${Config.api.host}/api/v1/docs` });
  });

  const shutdown = (signal: string) => {
    Logger.info('api_shutdown', { signal });
    server.close(async () => {
      await AppDataSource.destroy().catch(() => undefined);
      process.exit(0);
    });
  };
  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
};

bootstrap();
