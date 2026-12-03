import { Router } from 'express';
import { RateLimitMiddleware } from '@common/infra/http/middlewares/RateLimitMiddleware';
import AuthController from '../controllers/AuthController';

const AuthRouter = Router();
const authController = new AuthController();
const authLimiter = RateLimitMiddleware({ windowMs: 15 * 60 * 1000, limit: 20 });

AuthRouter.post('/register', authLimiter, authController.register);
AuthRouter.post('/login', authLimiter, authController.login);

export default AuthRouter;
