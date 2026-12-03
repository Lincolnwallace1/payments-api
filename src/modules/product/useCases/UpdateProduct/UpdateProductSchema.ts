import { CreateProductSchema } from '../CreateProduct/CreateProductSchema';

export const UpdateProductSchema = CreateProductSchema.omit({ currency: true })
  .partial()
  .refine((v) => Object.keys(v).length > 0, { message: 'Informe ao menos um campo para atualizar' });
