import { inject, injectable } from 'inversify';
import { EntityManager } from 'typeorm';
import Types from '@common/container/types';
import { IDatabaseProvider } from '@common/providers/DatabaseProvider/IDatabaseProvider';
import {
  ICreateOrderDTO,
  IListOrdersFilter,
  IOrderRepository,
} from '@modules/order/repositories/IOrderRepository';
import Order, { OrderStatus } from '../entities/Order';

@injectable()
class OrderRepository implements IOrderRepository {
  constructor(@inject(Types.DatabaseProvider) private readonly db: IDatabaseProvider) {}

  private repo(manager?: EntityManager) {
    return this.db.getRepository(Order, manager);
  }

  create(data: ICreateOrderDTO, manager?: EntityManager): Promise<Order> {
    const repo = this.repo(manager);
    return repo.save(repo.create(data));
  }

  findById(
    id: string,
    {
      withItems = false,
      manager,
      lock = false,
    }: { withItems?: boolean; manager?: EntityManager; lock?: boolean } = {},
  ): Promise<Order | null> {
    const qb = this.repo(manager).createQueryBuilder('o').where('o.id = :id', { id });
    if (withItems) qb.leftJoinAndSelect('o.items', 'items');
    // SELECT ... FOR UPDATE: serializa a criacao de pagamentos para o mesmo pedido
    if (lock) qb.setLock('pessimistic_write');
    return qb.getOne();
  }

  list({ offset, limit, userId, status }: IListOrdersFilter): Promise<[Order[], number]> {
    return this.repo().findAndCount({
      where: { ...(userId && { userId }), ...(status && { status }) },
      relations: { items: true },
      order: { createdAt: 'DESC' },
      skip: offset,
      take: limit,
    });
  }

  async updateStatus(id: string, status: OrderStatus, manager?: EntityManager): Promise<void> {
    await this.repo(manager).update({ id }, { status });
  }
}

export default OrderRepository;
