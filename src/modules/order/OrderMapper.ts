import Order from '@modules/order/infra/typeorm/entities/Order';

export const toOrderResponse = (o: Order) => ({
  id: o.id,
  userId: o.userId,
  status: o.status,
  totalCents: o.totalCents,
  currency: o.currency,
  items: (o.items ?? []).map((i) => ({
    id: i.id,
    productId: i.productId,
    quantity: i.quantity,
    unitPriceCents: i.unitPriceCents,
    totalCents: i.totalCents,
  })),
  createdAt: o.createdAt,
  updatedAt: o.updatedAt,
});
