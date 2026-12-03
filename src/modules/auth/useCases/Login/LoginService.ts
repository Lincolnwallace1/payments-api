import { z } from 'zod';
import argon2 from 'argon2';
import jwt, { SignOptions } from 'jsonwebtoken';
import { inject, injectable } from 'inversify';
import Config from '@config/index';
import Types from '@common/container/types';
import { AppError, Errors } from '@common/errors';
import { IUserRepository } from '@modules/user/repositories/IUserRepository';
import { LoginSchema } from './LoginSchema';

interface IRequest {
  data: z.infer<typeof LoginSchema>;
}

export interface ILoginResponse {
  accessToken: string;
  tokenType: 'Bearer';
  expiresIn: string;
}

// hash usado quando o usuario nao existe, para o tempo de resposta nao revelar quais emails existem
let dummyHash: Promise<string> | undefined;

@injectable()
class LoginService {
  constructor(@inject(Types.UserRepository) private readonly userRepository: IUserRepository) {}

  public async execute({ data }: IRequest): Promise<ILoginResponse> {
    const user = await this.userRepository.findByEmail(data.email, true);

    if (!user || !user.enabled) {
      dummyHash ??= argon2.hash('dummy-password-for-timing');
      await argon2.verify(await dummyHash, data.password).catch(() => false);
      throw new AppError(Errors.AUTH_INVALID_CREDENTIALS);
    }

    if (!(await argon2.verify(user.passwordHash, data.password)))
      throw new AppError(Errors.AUTH_INVALID_CREDENTIALS);

    const accessToken = jwt.sign({ role: user.role }, Config.auth.jwtSecret, {
      algorithm: 'HS256',
      subject: user.id,
      expiresIn: Config.auth.jwtExp as SignOptions['expiresIn'],
    });

    return { accessToken, tokenType: 'Bearer', expiresIn: Config.auth.jwtExp };
  }
}

export default LoginService;
