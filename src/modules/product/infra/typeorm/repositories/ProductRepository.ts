import { inject, injectable } from 'inversify';
import { EntityManager, ILike, In } from 'typeorm';
import Types from '@common/container/types';
import { IDatabaseProvider } from '@common/providers/DatabaseProvider/IDatabaseProvider';
import {
  ICreateProductDTO,
  IListProductsFilter,
  IProductRepository,
  IUpdateProductDTO,
} from '@modules/product/repositories/IProductRepository';
import Product from '../entities/Product';

@injectable()
class ProductRepository implements IProductRepository {
  constructor(@inject(Types.DatabaseProvider) private readonly db: IDatabaseProvider) {}

  private repo(manager?: EntityManager) {
    return this.db.getRepository(Product, manager);
  }

  create(data: ICreateProductDTO): Promise<Product> {
    return this.repo().save(this.repo().create(data));
  }

  findById(id: string): Promise<Product | null> {
    return this.repo().findOne({ where: { id } });
  }

  findByIds(ids: string[], manager?: EntityManager): Promise<Product[]> {
    return this.repo(manager).find({ where: { id: In(ids) } });
  }

  list({ offset, limit, active, search }: IListProductsFilter): Promise<[Product[], number]> {
    return this.repo().findAndCount({
      where: {
        ...(active !== undefined && { active }),
        ...(search && { name: ILike(`%${search}%`) }),
      },
      order: { createdAt: 'DESC' },
      skip: offset,
      take: limit,
    });
  }

  update(product: Product, data: IUpdateProductDTO): Promise<Product> {
    return this.repo().save(this.repo().merge(product, data));
  }
}

export default ProductRepository;
