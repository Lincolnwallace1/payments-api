import { z } from 'zod';
import { inject, injectable } from 'inversify';
import Types from '@common/container/types';
import { BuildPagination, IPaginated } from '@common/infra/http/helpers/Pagination';
import { IProductRepository } from '@modules/product/repositories/IProductRepository';
import Product from '@modules/product/infra/typeorm/entities/Product';
import { ListProductsSchema } from './ListProductsSchema';

@injectable()
class ListProductsService {
  constructor(@inject(Types.ProductRepository) private readonly productRepository: IProductRepository) {}

  // vitrine publica: somente produtos ativos
  public async execute({
    query,
  }: {
    query: z.infer<typeof ListProductsSchema>;
  }): Promise<IPaginated<Product>> {
    const [records, total] = await this.productRepository.list({ ...query, active: true });
    return BuildPagination(records, total, query);
  }
}

export default ListProductsService;
