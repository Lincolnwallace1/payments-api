import { z } from 'zod';
import argon2 from 'argon2';
import { inject, injectable } from 'inversify';
import Types from '@common/container/types';
import { AppError, Errors } from '@common/errors';
import { isUniqueViolation } from '@common/infra/typeorm/isUniqueViolation';
import { IUserRepository } from '@modules/user/repositories/IUserRepository';
import User from '@modules/user/infra/typeorm/entities/User';
import { RegisterSchema } from './RegisterSchema';

interface IRequest {
  data: z.infer<typeof RegisterSchema>;
}

@injectable()
class RegisterService {
  constructor(@inject(Types.UserRepository) private readonly userRepository: IUserRepository) {}

  public async execute({ data }: IRequest): Promise<User> {
    if (await this.userRepository.findByEmail(data.email)) throw new AppError(Errors.USER_EMAIL_IN_USE);

    const passwordHash = await argon2.hash(data.password);
    return this.userRepository.create({ name: data.name, email: data.email, passwordHash }).catch((err) => {
      // corrida entre dois cadastros simultaneos com o mesmo email
      if (isUniqueViolation(err, 'uq_users_email')) throw new AppError(Errors.USER_EMAIL_IN_USE);
      throw err;
    });
  }
}

export default RegisterService;
