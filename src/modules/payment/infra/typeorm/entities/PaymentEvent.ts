import { JsonObject } from '@common/infra/typeorm/JsonObject';
import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { PaymentEventSource, PaymentStatus } from '@modules/payment/domain/PaymentStatus';
import Payment from './Payment';

// historico imutavel de transicoes de estado do pagamento
@Entity('payment_events')
@Index('idx_payment_events_payment_created', ['paymentId', 'createdAt'])
class PaymentEvent {
  @PrimaryGeneratedColumn('increment', { type: 'bigint' })
  id: string;

  @Column({ name: 'payment_id', type: 'uuid' })
  paymentId: string;

  @ManyToOne(() => Payment, (payment) => payment.events, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'payment_id', foreignKeyConstraintName: 'fk_payment_events_payment' })
  payment_: Payment;

  @Column({
    name: 'from_status',
    type: 'enum',
    enum: PaymentStatus,
    enumName: 'payment_status',
    nullable: true,
  })
  fromStatus: PaymentStatus | null;

  @Column({ name: 'to_status', type: 'enum', enum: PaymentStatus, enumName: 'payment_status' })
  toStatus: PaymentStatus;

  @Column({ type: 'enum', enum: PaymentEventSource, enumName: 'payment_event_source' })
  source: PaymentEventSource;

  @Column({ type: 'text', nullable: true })
  reason: string | null;

  @Column({ type: 'jsonb', nullable: true })
  payload: JsonObject | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;
}

export default PaymentEvent;
