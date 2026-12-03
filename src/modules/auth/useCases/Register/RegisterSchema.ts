import { z } from 'zod';

export const RegisterSchema = z.object({
  name: z.string().trim().min(2).max(120),
  email: z.string().trim().toLowerCase().pipe(z.email().max(180)),
  password: z
    .string()
    .min(8, 'A senha deve ter pelo menos 8 caracteres')
    .max(72)
    .regex(/[A-Za-z]/, 'A senha deve conter letras')
    .regex(/\d/, 'A senha deve conter numeros'),
});
