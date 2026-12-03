import { rateLimit } from 'express-rate-limit';
import Config from '@config/index';
import { AppError, Errors } from '@common/errors';

export const RateLimitMiddleware = ({ windowMs, limit }: { windowMs: number; limit: number }) =>
  rateLimit({
    windowMs,
    limit,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    // em testes automatizados e de carga o limite atrapalharia as medicoes
    skip: () => Config.env === 'test',
    handler: (_req, res) => {
      res.status(429).json(new AppError(Errors.TOO_MANY_REQUESTS));
    },
  });
