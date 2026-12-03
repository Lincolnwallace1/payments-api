import { inject, injectable } from 'inversify';
import Types from '@common/container/types';
import { AppError, Errors } from '@common/errors';
import { IProductRepository } from '@modules/product/repositories/IProductRepository';
import Product from '@modules/product/infra/typeorm/entities/Product';

@injectable()
class GetProductService {
  constructor(@inject(Types.ProductRepository) private readonly productRepository: IProductRepository) {}

  public async execute({ id }: { id: string }): Promise<Product> {
    const product = await this.productRepository.findById(id);
    if (!product || !product.active) throw new AppError(Errors.PRODUCT_NOT_FOUND);
    return product;
  }
}

export default GetProductService;
