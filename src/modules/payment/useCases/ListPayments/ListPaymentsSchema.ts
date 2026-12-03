import { z } from 'zod';
import { PaginationSchema } from '@common/infra/http/helpers/Pagination';
import { PaymentMethod, PaymentStatus } from '@modules/payment/domain/PaymentStatus';

export const ListPaymentsSchema = PaginationSchema.extend({
  // aceita um ou varios status separados por virgula: ?status=approved,refunded
  status: z
    .string()
    .transform((v) => v.split(',').map((s) => s.trim()))
    .pipe(z.array(z.enum(PaymentStatus)))
    .optional(),
  method: z.enum(PaymentMethod).optional(),
  orderId: z.uuid().optional(),
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional(),
}).refine((q) => !q.from || !q.to || q.from <= q.to, {
  message: '`from` deve ser anterior a `to`',
  path: ['from'],
});
