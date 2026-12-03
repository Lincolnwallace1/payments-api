import { z } from 'zod';

export const PaginationSchema = z.object({
  offset: z.coerce.number().int().min(0).default(0),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export type IPagination = z.infer<typeof PaginationSchema>;

export interface IPaginated<T> {
  records: T[];
  metadata: { offset: number; limit: number; items: number; total: number };
}

export const BuildPagination = <T>(
  records: T[],
  total: number,
  { offset, limit }: IPagination,
): IPaginated<T> => ({
  records,
  metadata: { offset, limit, items: records.length, total },
});
