import 'reflect-metadata';
import express, { Express } from 'express';
import cors from 'cors';
import helmet from 'helmet';
import Config from '@config/index';
import { AppError, Errors } from '@common/errors';
import RequestContextMiddleware from './middlewares/RequestContextMiddleware';
import ExceptionMiddleware from './middlewares/ExceptionMiddleware';
import RoutesV1 from './routes/v1';
import { DocsRouter } from '@docs/index';

export const createApp = (): Express => {
  const app = express();

  app.disable('x-powered-by');
  app.set('trust proxy', Config.api.trustProxy);
  app.use(helmet());
  app.use(cors({ origin: Config.api.corsOrigin }));
  app.use(RequestContextMiddleware);
  app.use(
    express.json({
      limit: '32kb',
      // guarda o corpo bruto: a assinatura HMAC do webhook e calculada sobre os bytes originais
      verify: (req, _res, buf) => {
        (req as express.Request).rawBody = buf;
      },
    }),
  );

  if (Config.swagger.enabled) app.use('/api/v1', DocsRouter);
  app.use('/api/v1', RoutesV1);

  app.use((_req, _res, next) => next(new AppError(Errors.ROUTE_NOT_FOUND)));
  app.use(ExceptionMiddleware);

  return app;
};
