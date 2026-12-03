import { EntityManager } from 'typeorm';
import Order, { OrderStatus } from '@modules/order/infra/typeorm/entities/Order';
import { IPagination } from '@common/infra/http/helpers/Pagination';

export interface ICreateOrderDTO {
  userId: string;
  totalCents: number;
  currency: string;
  items: { productId: string; quantity: number; unitPriceCents: number; totalCents: number }[];
}

export interface IListOrdersFilter extends IPagination {
  userId?: string;
  status?: OrderStatus;
}

export interface IOrderRepository {
  create(data: ICreateOrderDTO, manager?: EntityManager): Promise<Order>;
  findById(
    id: string,
    options?: { withItems?: boolean; manager?: EntityManager; lock?: boolean },
  ): Promise<Order | null>;
  list(filter: IListOrdersFilter): Promise<[Order[], number]>;
  updateStatus(id: string, status: OrderStatus, manager?: EntityManager): Promise<void>;
}
