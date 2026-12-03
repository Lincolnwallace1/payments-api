import { z } from 'zod';

export const CreateProductSchema = z.object({
  name: z.string().trim().min(2).max(120),
  description: z.string().trim().max(2000).nullish(),
  priceCents: z.number().int('priceCents deve ser inteiro (centavos)').positive().max(100_000_000),
  currency: z.literal('BRL').default('BRL'),
  active: z.boolean().default(true),
});
