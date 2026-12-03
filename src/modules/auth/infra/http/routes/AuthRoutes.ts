import { Router } from 'express';
import { RateLimitMiddleware } from '@common/infra/http/middlewares/RateLimitMiddleware';
import AuthController from '../controllers/AuthController';

const AuthRouter = Router();
const authController = new AuthController();
const FIFTEEN_MINUTES = 15 * 60 * 1000;

// por IP: 20 requisicoes / 15 min
const ipLimiter = RateLimitMiddleware({ windowMs: FIFTEEN_MINUTES, limit: 20 });
// por conta: 5 logins com falha / 15 min, mesmo que o atacante troque de IP
const accountLimiter = RateLimitMiddleware({
  windowMs: FIFTEEN_MINUTES,
  limit: 5,
  skipSuccessfulRequests: true,
  keyGenerator: (req) =>
    `login:${String(req.body?.email ?? '')
      .trim()
      .toLowerCase()}`,
});

AuthRouter.post('/register', ipLimiter, authController.register);
AuthRouter.post('/login', ipLimiter, accountLimiter, authController.login);

export default AuthRouter;
