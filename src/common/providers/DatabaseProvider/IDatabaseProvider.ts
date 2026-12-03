import { EntityManager, EntityTarget, ObjectLiteral, Repository } from 'typeorm';

export interface IDatabaseProvider {
  getRepository<T extends ObjectLiteral>(entity: EntityTarget<T>, manager?: EntityManager): Repository<T>;
  transaction<T>(work: (manager: EntityManager) => Promise<T>): Promise<T>;
  ping(): Promise<boolean>;
}
