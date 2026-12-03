import { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import Config from '@config/index';
import AppContainer, { Types } from '@common/container';
import { AppError, Errors } from '@common/errors';
import { IUserRepository } from '@modules/user/repositories/IUserRepository';
import { UserRole } from '@modules/user/infra/typeorm/entities/User';

type Mode = 'REQUIRED' | 'ADMIN';

const AuthenticationMiddleware =
  (mode: Mode = 'REQUIRED') =>
  async (req: Request, _res: Response, next: NextFunction) => {
    const [scheme, token] = (req.header('authorization') ?? '').split(' ');
    if (scheme !== 'Bearer' || !token) throw new AppError(Errors.AUTH_TOKEN_MISSING);

    let userId: string;
    try {
      const payload = jwt.verify(token, Config.auth.jwtSecret, { algorithms: ['HS256'] }) as jwt.JwtPayload;
      userId = String(payload.sub);
    } catch {
      throw new AppError(Errors.AUTH_TOKEN_INVALID);
    }

    // recarrega o usuario: usuarios desativados perdem acesso imediatamente e o papel vem do banco
    const user = await AppContainer.get<IUserRepository>(Types.UserRepository).findById(userId);
    if (!user || !user.enabled) throw new AppError(Errors.AUTH_TOKEN_INVALID);
    if (mode === 'ADMIN' && user.role !== UserRole.ADMIN) throw new AppError(Errors.AUTH_FORBIDDEN);

    req.auth = { userId: user.id, role: user.role };
    next();
  };

export default AuthenticationMiddleware;
