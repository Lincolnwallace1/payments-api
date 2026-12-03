import User, { UserRole } from '@modules/user/infra/typeorm/entities/User';

export interface ICreateUserDTO {
  name: string;
  email: string;
  passwordHash: string;
  role?: UserRole;
}

export interface IUserRepository {
  create(data: ICreateUserDTO): Promise<User>;
  findById(id: string): Promise<User | null>;
  findByEmail(email: string, withPassword?: boolean): Promise<User | null>;
}
