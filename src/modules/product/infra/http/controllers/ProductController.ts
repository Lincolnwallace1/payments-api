import { Request, Response } from 'express';
import AppContainer from '@common/container';
import { ParseZodValidationError } from '@common/errors';
import { toProductResponse } from '@modules/product/ProductMapper';
import { CreateProductSchema, CreateProductService } from '@modules/product/useCases/CreateProduct';
import { ProductIdSchema, UpdateProductSchema, UpdateProductService } from '@modules/product/useCases/UpdateProduct';
import { ListProductsSchema, ListProductsService } from '@modules/product/useCases/ListProducts';
import { GetProductService } from '@modules/product/useCases/GetProduct';

const parse = <T>(promise: Promise<T>) =>
  promise.catch((err) => {
    throw ParseZodValidationError(err);
  });

class ProductController {
  async list(req: Request, res: Response) {
    const query = await parse(ListProductsSchema.parseAsync(req.query));
    const page = await AppContainer.get(ListProductsService).execute({ query });
    res.json({ ...page, records: page.records.map(toProductResponse) });
  }

  async get(req: Request, res: Response) {
    const { id } = await parse(ProductIdSchema.parseAsync(req.params));
    const product = await AppContainer.get(GetProductService).execute({ id });
    res.json(toProductResponse(product));
  }

  async create(req: Request, res: Response) {
    const data = await parse(CreateProductSchema.parseAsync(req.body));
    const product = await AppContainer.get(CreateProductService).execute({ data });
    res.status(201).json(toProductResponse(product));
  }

  async update(req: Request, res: Response) {
    const { id } = await parse(ProductIdSchema.parseAsync(req.params));
    const data = await parse(UpdateProductSchema.parseAsync(req.body));
    const product = await AppContainer.get(UpdateProductService).execute({ id, data });
    res.json(toProductResponse(product));
  }
}

export default ProductController;
