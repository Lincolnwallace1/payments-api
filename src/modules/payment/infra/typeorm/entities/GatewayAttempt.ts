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
import { GatewayOperation } from '@modules/payment/domain/PaymentStatus';
import Payment from './Payment';

// log de cada chamada ao gateway (sucesso ou erro), para auditoria e diagnostico
@Entity('gateway_attempts')
@Index('idx_gateway_attempts_payment', ['paymentId'])
class GatewayAttempt {
  @PrimaryGeneratedColumn('increment', { type: 'bigint' })
  id: string;

  @Column({ name: 'payment_id', type: 'uuid' })
  paymentId: string;

  @ManyToOne(() => Payment, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'payment_id', foreignKeyConstraintName: 'fk_gateway_attempts_payment' })
  payment_: Payment;

  @Column({ type: 'enum', enum: GatewayOperation, enumName: 'gateway_operation' })
  operation: GatewayOperation;

  @Column({ type: 'integer' })
  attempt: number;

  @Column({ name: 'http_status', type: 'integer', nullable: true })
  httpStatus: number | null;

  @Column({ name: 'error_code', type: 'varchar', length: 80, nullable: true })
  errorCode: string | null;

  @Column({ name: 'duration_ms', type: 'integer' })
  durationMs: number;

  @Column({ name: 'request_body', type: 'jsonb', nullable: true })
  requestBody: JsonObject | null;

  @Column({ name: 'response_body', type: 'jsonb', nullable: true })
  responseBody: JsonObject | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;
}

export default GatewayAttempt;
