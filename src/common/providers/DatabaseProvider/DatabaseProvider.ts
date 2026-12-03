import { injectable } from 'inversify';
import { EntityManager, EntityTarget, ObjectLiteral, Repository } from 'typeorm';
import AppDataSource from '@common/infra/typeorm';
import { IDatabaseProvider } from './IDatabaseProvider';

@injectable()
class DatabaseProvider implements IDatabaseProvider {
  getRepository<T extends ObjectLiteral>(entity: EntityTarget<T>, manager?: EntityManager): Repository<T> {
    return (manager ?? AppDataSource.manager).getRepository(entity);
  }

  transaction<T>(work: (manager: EntityManager) => Promise<T>): Promise<T> {
    return AppDataSource.transaction(work);
  }

  async ping(): Promise<boolean> {
    try {
      await AppDataSource.query('SELECT 1');
      return true;
    } catch {
      return false;
    }
  }
}

export default DatabaseProvider;
