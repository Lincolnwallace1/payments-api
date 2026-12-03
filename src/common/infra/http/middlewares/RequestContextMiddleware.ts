import { randomUUID } from 'node:crypto';
import { NextFunction, Request, Response } from 'express';
import Logger from '@common/logs';

// atribui um requestId (ou reaproveita X-Request-Id) e loga cada requisicao em JSON
const RequestContextMiddleware = (req: Request, res: Response, next: NextFunction) => {
  const incoming = req.header('x-request-id');
  req.id = incoming && /^[\w-]{1,64}$/.test(incoming) ? incoming : randomUUID();
  res.setHeader('X-Request-Id', req.id);

  const start = process.hrtime.bigint();
  res.on('finish', () => {
    const durationMs = Number(process.hrtime.bigint() - start) / 1e6;
    Logger.http('request', {
      requestId: req.id,
      method: req.method,
      path: req.originalUrl.split('?')[0],
      status: res.statusCode,
      durationMs: Math.round(durationMs),
      userId: req.auth?.userId,
    });
  });
  next();
};

export default RequestContextMiddleware;
