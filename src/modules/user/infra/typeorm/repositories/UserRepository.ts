import { inject, injectable } from 'inversify';
import Types from '@common/container/types';
import { IDatabaseProvider } from '@common/providers/DatabaseProvider/IDatabaseProvider';
import { ICreateUserDTO, IUserRepository } from '@modules/user/repositories/IUserRepository';
import User from '../entities/User';

@injectable()
class UserRepository implements IUserRepository {
  constructor(@inject(Types.DatabaseProvider) private readonly db: IDatabaseProvider) {}

  private get repo() {
    return this.db.getRepository(User);
  }

  create(data: ICreateUserDTO): Promise<User> {
    return this.repo.save(this.repo.create(data));
  }

  findById(id: string): Promise<User | null> {
    return this.repo.findOne({ where: { id } });
  }

  findByEmail(email: string, withPassword = false): Promise<User | null> {
    const qb = this.repo.createQueryBuilder('u').where('u.email = :email', { email });
    if (withPassword) qb.addSelect('u.passwordHash');
    return qb.getOne();
  }
}

export default UserRepository;
