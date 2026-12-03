import { ContainerModule } from 'inversify';
import Types from '@common/container/types';
import { IProductRepository } from '@modules/product/repositories/IProductRepository';
import ProductRepository from '@modules/product/infra/typeorm/repositories/ProductRepository';

const ProductContainer = new ContainerModule(({ bind }) => {
  bind<IProductRepository>(Types.ProductRepository).to(ProductRepository).inSingletonScope();
});

export default ProductContainer;
