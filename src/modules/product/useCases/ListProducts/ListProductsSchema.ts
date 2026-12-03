import { z } from 'zod';
import { PaginationSchema } from '@common/infra/http/helpers/Pagination';

export const ListProductsSchema = PaginationSchema.extend({
  search: z.string().trim().min(1).max(120).optional(),
});
