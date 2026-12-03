import ErrorsJson from '@assets/errors/Errors.json';
import { IErrorDetail } from './ErrorDetail';

export type ErrorCode = keyof typeof ErrorsJson;
export const Errors = ErrorsJson as Record<ErrorCode, IErrorDetail>;

export { default as AppError } from './AppError';
export { ParseZodValidationError } from './ZodError';
export type { IErrorDetail };
