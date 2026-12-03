import { ContainerModule } from 'inversify';
import Types from '@common/container/types';
import { IUserRepository } from '@modules/user/repositories/IUserRepository';
import UserRepository from '@modules/user/infra/typeorm/repositories/UserRepository';

const UserContainer = new ContainerModule(({ bind }) => {
  bind<IUserRepository>(Types.UserRepository).to(UserRepository).inSingletonScope();
});

export default UserContainer;
