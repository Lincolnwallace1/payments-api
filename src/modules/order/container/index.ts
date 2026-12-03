import { ContainerModule } from 'inversify';
import Types from '@common/container/types';
import { IOrderRepository } from '@modules/order/repositories/IOrderRepository';
import OrderRepository from '@modules/order/infra/typeorm/repositories/OrderRepository';

const OrderContainer = new ContainerModule(({ bind }) => {
  bind<IOrderRepository>(Types.OrderRepository).to(OrderRepository).inSingletonScope();
});

export default OrderContainer;
