import { ZodError } from 'zod';
import ErrorsJson from '@assets/errors/Errors.json';
import AppError from './AppError';

export const ParseZodValidationError = (err: unknown): AppError => {
  if (!(err instanceof ZodError)) return err as AppError;
  const base = ErrorsJson.VALIDATION_ERROR;
  return new AppError(
    err.issues.map((issue) => ({
      ...base,
      detail: issue.message,
      field: issue.path.join('.'),
    })),
    400,
  );
};
