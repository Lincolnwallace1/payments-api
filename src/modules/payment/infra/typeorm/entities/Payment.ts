import { JsonObject } from '@common/infra/typeorm/JsonObject';
import {
  Check,
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  OneToMany,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
  VersionColumn,
} from 'typeorm';
import Order from '@modules/order/infra/typeorm/entities/Order';
import User from '@modules/user/infra/typeorm/entities/User';
import { PaymentMethod, PaymentStatus } from '@modules/payment/domain/PaymentStatus';
import PaymentEvent from './PaymentEvent';

@Entity('payments')
@Index('uq_payments_user_idempotency_key', ['userId', 'idempotencyKey'], { unique: true })
@Index('uq_payments_gateway_payment_id', ['gatewayPaymentId'], { unique: true })
@Index('uq_payments_active_per_order', ['orderId'], {
  unique: true,
  where: `"status" IN ('created', 'processing', 'retrying', 'parked', 'pending', 'cancelling', 'approved', 'refunding')`,
})
@Index('idx_payments_status_created', ['status', 'createdAt'])
// jobs de recuperacao: pagamentos parados ha mais de X por status
@Index('idx_payments_status_updated', ['status', 'updatedAt'])
@Index('idx_payments_pending_expires', ['expiresAt'], { where: `"status" = 'pending'` })
@Index('idx_payments_user_created', ['userId', 'createdAt'])
@Check('ck_payments_amount_positive', '"amount_cents" > 0')
class Payment {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'order_id', type: 'uuid' })
  orderId: string;

  @ManyToOne(() => Order, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'order_id', foreignKeyConstraintName: 'fk_payments_order' })
  order_: Order;

  @Column({ name: 'user_id', type: 'uuid' })
  userId: string;

  @ManyToOne(() => User, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'user_id', foreignKeyConstraintName: 'fk_payments_user' })
  user_: User;

  @Column({ name: 'amount_cents', type: 'integer' })
  amountCents: number;

  @Column({ type: 'char', length: 3, default: 'BRL' })
  currency: string;

  @Column({ type: 'enum', enum: PaymentMethod, enumName: 'payment_method' })
  method: PaymentMethod;

  @Column({ type: 'enum', enum: PaymentStatus, enumName: 'payment_status', default: PaymentStatus.CREATED })
  status: PaymentStatus;

  @Column({ name: 'idempotency_key', type: 'varchar', length: 120 })
  idempotencyKey: string;

  // hash do corpo da requisicao: mesma chave + corpo diferente = 409
  @Column({ name: 'request_hash', type: 'char', length: 64 })
  requestHash: string;

  @Column({ name: 'gateway_payment_id', type: 'varchar', length: 120, nullable: true })
  gatewayPaymentId: string | null;

  @Column({ name: 'gateway_status', type: 'varchar', length: 40, nullable: true })
  gatewayStatus: string | null;

  @Column({ name: 'pix_code', type: 'text', nullable: true })
  pixCode: string | null;

  @Column({ name: 'failure_code', type: 'varchar', length: 80, nullable: true })
  failureCode: string | null;

  @Column({ name: 'failure_message', type: 'text', nullable: true })
  failureMessage: string | null;

  // total de envios ao gateway (nunca e zerado)
  @Column({ type: 'integer', default: 0 })
  attempts: number;

  // falhas transitorias consecutivas no ciclo atual (zerado quando o pagamento sai de parked)
  @Column({ name: 'retry_count', type: 'integer', default: 0 })
  retryCount: number;

  // validade do PIX: pagamentos pending vencidos sao expirados por um job
  @Column({ name: 'expires_at', type: 'timestamptz', nullable: true })
  expiresAt: Date | null;

  @VersionColumn({ type: 'integer', default: 1 })
  version: number;

  @Column({ type: 'jsonb', default: () => `'{}'` })
  metadata: JsonObject;

  @Column({ name: 'processed_at', type: 'timestamptz', nullable: true })
  processedAt: Date | null;

  @OneToMany(() => PaymentEvent, (event) => event.payment_)
  events: PaymentEvent[];

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;
}

export default Payment;
