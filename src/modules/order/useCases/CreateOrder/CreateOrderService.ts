import { z } from 'zod';
import { inject, injectable } from 'inversify';
import Types from '@common/container/types';
import { AppError, Errors } from '@common/errors';
import { IDatabaseProvider } from '@common/providers/DatabaseProvider/IDatabaseProvider';
import { IOrderRepository } from '@modules/order/repositories/IOrderRepository';
import { IProductRepository } from '@modules/product/repositories/IProductRepository';
import Order from '@modules/order/infra/typeorm/entities/Order';
import { CreateOrderSchema } from './CreateOrderSchema';

// R$ 10.000.000,00 por pedido
export const MAX_ORDER_TOTAL_CENTS = 1_000_000_000;

interface IRequest {
  userId: string;
  data: z.infer<typeof CreateOrderSchema>;
}

@injectable()
class CreateOrderService {
  constructor(
    @inject(Types.DatabaseProvider) private readonly db: IDatabaseProvider,
    @inject(Types.OrderRepository) private readonly orderRepository: IOrderRepository,
    @inject(Types.ProductRepository) private readonly productRepository: IProductRepository,
  ) {}

  public async execute({ userId, data }: IRequest): Promise<Order> {
    return this.db.transaction(async (manager) => {
      const products = await this.productRepository.findByIds(
        data.items.map((i) => i.productId),
        manager,
      );
      const byId = new Map(products.map((p) => [p.id, p]));

      // preco vem sempre do banco (snapshot); o cliente nunca informa valores
      const items = data.items.map(({ productId, quantity }) => {
        const product = byId.get(productId);
        if (!product) throw new AppError({ ...Errors.PRODUCT_NOT_FOUND, field: productId });
        if (!product.active) throw new AppError({ ...Errors.PRODUCT_INACTIVE, field: productId });
        return {
          productId,
          quantity,
          unitPriceCents: product.priceCents,
          totalCents: product.priceCents * quantity,
        };
      });

      const totalCents = items.reduce((sum, i) => sum + i.totalCents, 0);
      // valores em integer (32 bits) no banco: o limite por transacao fica bem abaixo de 2^31
      if (totalCents > MAX_ORDER_TOTAL_CENTS) throw new AppError(Errors.ORDER_TOTAL_TOO_LARGE);
      return this.orderRepository.create({ userId, totalCents, currency: 'BRL', items }, manager);
    });
  }
}

export default CreateOrderService;
