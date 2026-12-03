import { z } from 'zod';

export const PaymentActionSchema = z
  .object({ reason: z.string().trim().min(3).max(255).optional() })
  .default({});
