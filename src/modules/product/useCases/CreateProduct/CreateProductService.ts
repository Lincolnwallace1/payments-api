import { z } from 'zod';
import { inject, injectable } from 'inversify';
import Types from '@common/container/types';
import { IProductRepository } from '@modules/product/repositories/IProductRepository';
import Product from '@modules/product/infra/typeorm/entities/Product';
import { CreateProductSchema } from './CreateProductSchema';

@injectable()
class CreateProductService {
  constructor(@inject(Types.ProductRepository) private readonly productRepository: IProductRepository) {}

  public execute({ data }: { data: z.infer<typeof CreateProductSchema> }): Promise<Product> {
    return this.productRepository.create(data);
  }
}

export default CreateProductService;
