import { z } from 'zod';
import { PaymentMethod } from '@modules/payment/domain/PaymentStatus';

export const CreatePaymentSchema = z.object({
  orderId: z.uuid(),
  method: z.enum(PaymentMethod),
  // o sandbox do Juntos Se Faz permite escolher o resultado; util para testes
  simulate: z.enum(['pending', 'approved', 'declined', 'failed']).optional(),
});

export const IdempotencyKeySchema = z
  .string({ error: 'Header Idempotency-Key obrigatorio' })
  .trim()
  .min(8, 'Idempotency-Key deve ter entre 8 e 120 caracteres')
  .max(120, 'Idempotency-Key deve ter entre 8 e 120 caracteres')
  .regex(/^[A-Za-z0-9_\-:.]+$/, 'Idempotency-Key contem caracteres invalidos');
