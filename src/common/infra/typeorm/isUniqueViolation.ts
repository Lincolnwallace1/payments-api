import { QueryFailedError } from 'typeorm';

// 23505 = unique_violation no Postgres
export const isUniqueViolation = (err: unknown, constraint?: string): boolean => {
  if (!(err instanceof QueryFailedError)) return false;
  const driverError = err.driverError as { code?: string; constraint?: string };
  return driverError?.code === '23505' && (!constraint || driverError.constraint === constraint);
};
