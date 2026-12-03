import { z } from 'zod';

export const CreateOrderSchema = z.object({
  items: z
    .array(
      z.object({
        productId: z.uuid(),
        quantity: z.number().int().min(1).max(100),
      }),
    )
    .min(1, 'O pedido precisa de ao menos um item')
    .max(50)
    .refine((items) => new Set(items.map((i) => i.productId)).size === items.length, {
      message: 'Produtos repetidos: agrupe usando quantity',
    }),
});
