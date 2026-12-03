import { NextFunction, Request, Response } from 'express';
import Config from '@config/index';
import Logger from '@common/logs';
import { AppError, Errors } from '@common/errors';
import {
  SIGNATURE_HEADER,
  TIMESTAMP_HEADER,
  verifyWebhookSignature,
} from '@modules/webhook/domain/WebhookSignature';

const WebhookSignatureMiddleware = (req: Request, _res: Response, next: NextFunction) => {
  const valid = verifyWebhookSignature({
    secret: Config.webhook.secret,
    signature: req.header(SIGNATURE_HEADER),
    timestamp: req.header(TIMESTAMP_HEADER),
    rawBody: req.rawBody,
    toleranceSeconds: Config.webhook.toleranceSeconds,
  });
  if (!valid) {
    Logger.warn('webhook_invalid_signature', { requestId: req.id, ip: req.ip });
    throw new AppError(Errors.WEBHOOK_INVALID_SIGNATURE);
  }
  next();
};

export default WebhookSignatureMiddleware;
