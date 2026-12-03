import { NextFunction, Request, Response } from 'express';
import { AppError, Errors } from '@common/errors';
import { UserRole } from '@modules/user/infra/typeorm/entities/User';

// usar depois do AuthenticationMiddleware: confere o papel ja carregado, sem consultar o banco de novo
const RequireRoleMiddleware = (role: UserRole) => (req: Request, _res: Response, next: NextFunction) => {
  if (req.auth?.role !== role) throw new AppError(Errors.AUTH_FORBIDDEN);
  next();
};

export default RequireRoleMiddleware;
