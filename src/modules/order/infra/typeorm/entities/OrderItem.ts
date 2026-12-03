import { Check, Column, Entity, Index, JoinColumn, ManyToOne, PrimaryGeneratedColumn } from 'typeorm';
import Product from '@modules/product/infra/typeorm/entities/Product';
import Order from './Order';

@Entity('order_items')
@Index('idx_order_items_order', ['orderId'])
@Check('ck_order_items_quantity_positive', '"quantity" > 0')
class OrderItem {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'order_id', type: 'uuid' })
  orderId: string;

  @ManyToOne(() => Order, (order) => order.items, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'order_id', foreignKeyConstraintName: 'fk_order_items_order' })
  order_: Order;

  @Column({ name: 'product_id', type: 'uuid' })
  productId: string;

  @ManyToOne(() => Product, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'product_id', foreignKeyConstraintName: 'fk_order_items_product' })
  product_: Product;

  @Column({ type: 'integer' })
  quantity: number;

  // snapshot do preco no momento da compra
  @Column({ name: 'unit_price_cents', type: 'integer' })
  unitPriceCents: number;

  @Column({ name: 'total_cents', type: 'integer' })
  totalCents: number;
}

export default OrderItem;
