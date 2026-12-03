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

  async withAdvisoryLock<T>(name: string, work: () => Promise<T>): Promise<T | null> {
    // o lock de sessao exige a mesma conexao para obter e liberar
    const runner = AppDataSource.createQueryRunner();
    await runner.connect();
    try {
      const [{ locked }] = await runner.query('SELECT pg_try_advisory_lock(hashtext($1)) AS locked', [name]);
      if (!locked) return null;
      try {
        return await work();
      } finally {
        await runner.query('SELECT pg_advisory_unlock(hashtext($1))', [name]);
      }
    } finally {
      await runner.release();
    }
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
