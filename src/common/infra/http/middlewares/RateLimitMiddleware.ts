import { Request } from 'express';
import { rateLimit } from 'express-rate-limit';
import Config from '@config/index';
import { AppError, Errors } from '@common/errors';

interface IRateLimitOptions {
  windowMs: number;
  limit: number;
  // padrao: IP do cliente (confiavel apenas com TRUST_PROXY configurado corretamente)
  keyGenerator?: (req: Request) => string;
  // conta apenas requisicoes que falharam (ex.: senha errada)
  skipSuccessfulRequests?: boolean;
}

export const RateLimitMiddleware = ({
  windowMs,
  limit,
  keyGenerator,
  skipSuccessfulRequests,
}: IRateLimitOptions) =>
  rateLimit({
    windowMs,
    limit,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    ...(keyGenerator && { keyGenerator }),
    skipSuccessfulRequests,
    // sem TRUST_PROXY o X-Forwarded-For e ignorado de proposito (nao confiamos em IP informado pelo cliente)
    validate: { xForwardedForHeader: false },
    // em testes automatizados e de carga o limite atrapalharia as medicoes
    skip: () => Config.env === 'test',
    handler: (_req, res) => {
      res.status(429).json(new AppError(Errors.TOO_MANY_REQUESTS));
    },
  });
