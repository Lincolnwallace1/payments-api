import { NextFunction, Request, Response } from 'express';
import { AppError, Errors } from '@common/errors';
import Logger from '@common/logs';

const ExceptionMiddleware = (err: unknown, req: Request, res: Response, _next: NextFunction) => {
  if (err instanceof AppError) {
    if (err.status >= 500) Logger.error('app_error', { requestId: req.id, errors: err.errors });
    res.status(err.status).json(err);
    return;
  }

  // erros do body-parser do express
  const bodyErr = err as { type?: string };
  if (bodyErr?.type === 'entity.parse.failed') {
    res.status(400).json(new AppError(Errors.MALFORMED_JSON));
    return;
  }
  if (bodyErr?.type === 'entity.too.large') {
    res.status(413).json(new AppError(Errors.PAYLOAD_TOO_LARGE));
    return;
  }

  Logger.error('unhandled_error', {
    requestId: req.id,
    error: err instanceof Error ? { message: err.message, stack: err.stack } : err,
  });
  res.status(500).json(new AppError(Errors.NOT_MAPPED_ERROR));
};

export default ExceptionMiddleware;
