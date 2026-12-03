import Product from '@modules/product/infra/typeorm/entities/Product';

export const toProductResponse = (p: Product) => ({
  id: p.id,
  name: p.name,
  description: p.description,
  priceCents: p.priceCents,
  currency: p.currency,
  active: p.active,
  createdAt: p.createdAt,
  updatedAt: p.updatedAt,
});
