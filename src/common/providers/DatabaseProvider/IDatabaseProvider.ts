import { EntityManager, EntityTarget, ObjectLiteral, Repository } from 'typeorm';

export interface IDatabaseProvider {
  getRepository<T extends ObjectLiteral>(entity: EntityTarget<T>, manager?: EntityManager): Repository<T>;
  transaction<T>(work: (manager: EntityManager) => Promise<T>): Promise<T>;
  /**
   * Executa `work` somente se conseguir o advisory lock `name` do Postgres (sem esperar).
   * Garante que um job periodico rode em apenas um worker por vez. Retorna null se outro tem o lock.
   */
  withAdvisoryLock<T>(name: string, work: () => Promise<T>): Promise<T | null>;
  ping(): Promise<boolean>;
}
