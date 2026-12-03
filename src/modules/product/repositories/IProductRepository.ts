import { EntityManager } from 'typeorm';
import Product from '@modules/product/infra/typeorm/entities/Product';
import { IPagination } from '@common/infra/http/helpers/Pagination';

export interface ICreateProductDTO {
  name: string;
  description?: string | null;
  priceCents: number;
  currency?: string;
  active?: boolean;
}

export type IUpdateProductDTO = Partial<ICreateProductDTO>;

export interface IListProductsFilter extends IPagination {
  active?: boolean;
  search?: string;
}

export interface IProductRepository {
  create(data: ICreateProductDTO): Promise<Product>;
  findById(id: string): Promise<Product | null>;
  findByIds(ids: string[], manager?: EntityManager): Promise<Product[]>;
  list(filter: IListProductsFilter): Promise<[Product[], number]>;
  update(product: Product, data: IUpdateProductDTO): Promise<Product>;
}
