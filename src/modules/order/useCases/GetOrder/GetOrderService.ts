import { inject, injectable } from 'inversify';
import Types from '@common/container/types';
import { AppError, Errors } from '@common/errors';
import { IOrderRepository } from '@modules/order/repositories/IOrderRepository';
import Order from '@modules/order/infra/typeorm/entities/Order';
import { UserRole } from '@modules/user/infra/typeorm/entities/User';

@injectable()
class GetOrderService {
  constructor(@inject(Types.OrderRepository) private readonly orderRepository: IOrderRepository) {}

  public async execute({
    id,
    auth,
  }: {
    id: string;
    auth: { userId: string; role: UserRole };
  }): Promise<Order> {
    const order = await this.orderRepository.findById(id, { withItems: true });
    // 404 (e nao 403) para pedidos de outros usuarios: nao revela que o id existe
    if (!order || (auth.role !== UserRole.ADMIN && order.userId !== auth.userId)) {
      throw new AppError(Errors.ORDER_NOT_FOUND);
    }
    return order;
  }
}

export default GetOrderService;
