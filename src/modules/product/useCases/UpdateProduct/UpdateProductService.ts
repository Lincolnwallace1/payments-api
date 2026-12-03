import { z } from 'zod';
import { inject, injectable } from 'inversify';
import Types from '@common/container/types';
import { AppError, Errors } from '@common/errors';
import { IProductRepository } from '@modules/product/repositories/IProductRepository';
import Product from '@modules/product/infra/typeorm/entities/Product';
import { UpdateProductSchema } from './UpdateProductSchema';

@injectable()
class UpdateProductService {
  constructor(@inject(Types.ProductRepository) private readonly productRepository: IProductRepository) {}

  public async execute({
    id,
    data,
  }: {
    id: string;
    data: z.infer<typeof UpdateProductSchema>;
  }): Promise<Product> {
    const product = await this.productRepository.findById(id);
    if (!product) throw new AppError(Errors.PRODUCT_NOT_FOUND);
    return this.productRepository.update(product, data);
  }
}

export default UpdateProductService;
