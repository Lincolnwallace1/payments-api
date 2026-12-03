import { z } from 'zod';
import { PaginationSchema } from '@common/infra/http/helpers/Pagination';
import { OrderStatus } from '@modules/order/infra/typeorm/entities/Order';

export const ListOrdersSchema = PaginationSchema.extend({
  status: z.enum(OrderStatus).optional(),
});
