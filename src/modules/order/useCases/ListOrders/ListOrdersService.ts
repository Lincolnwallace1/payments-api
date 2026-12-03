import { z } from 'zod';
import { inject, injectable } from 'inversify';
import Types from '@common/container/types';
import { BuildPagination, IPaginated } from '@common/infra/http/helpers/Pagination';
import { IOrderRepository } from '@modules/order/repositories/IOrderRepository';
import Order from '@modules/order/infra/typeorm/entities/Order';
import { UserRole } from '@modules/user/infra/typeorm/entities/User';
import { ListOrdersSchema } from './ListOrdersSchema';

interface IRequest {
  auth: { userId: string; role: UserRole };
  query: z.infer<typeof ListOrdersSchema>;
}

@injectable()
class ListOrdersService {
  constructor(@inject(Types.OrderRepository) private readonly orderRepository: IOrderRepository) {}

  // cliente ve apenas os proprios pedidos; admin ve todos
  public async execute({ auth, query }: IRequest): Promise<IPaginated<Order>> {
    const userId = auth.role === UserRole.ADMIN ? undefined : auth.userId;
    const [records, total] = await this.orderRepository.list({ ...query, userId });
    return BuildPagination(records, total, query);
  }
}

export default ListOrdersService;
