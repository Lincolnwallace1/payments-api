import { ParseZodValidationError } from '@common/errors';

// converte erros do zod em AppError 400 padronizado
export const parse = <T>(promise: Promise<T>): Promise<T> =>
  promise.catch((err) => {
    throw ParseZodValidationError(err);
  });
