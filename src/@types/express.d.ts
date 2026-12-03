import { UserRole } from '@modules/user/infra/typeorm/entities/User';

declare global {
  namespace Express {
    interface Request {
      id: string;
      auth?: { userId: string; role: UserRole };
      rawBody?: Buffer;
    }
  }
}

export {};
