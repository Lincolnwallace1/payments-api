import { JsonObject } from '@common/infra/typeorm/JsonObject';
import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';

export enum WebhookEventStatus {
  RECEIVED = 'received',
  PROCESSED = 'processed',
  IGNORED = 'ignored',
  FAILED = 'failed',
}

// UNIQUE(provider, event_id) garante idempotencia: o mesmo evento nunca e processado duas vezes
@Entity('webhook_events')
@Index('uq_webhook_events_provider_event', ['provider', 'eventId'], { unique: true })
class WebhookEvent {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'varchar', length: 40 })
  provider: string;

  @Column({ name: 'event_id', type: 'varchar', length: 120 })
  eventId: string;

  @Column({ name: 'event_type', type: 'varchar', length: 80 })
  eventType: string;

  @Column({ type: 'jsonb' })
  payload: JsonObject;

  @Column({
    type: 'enum',
    enum: WebhookEventStatus,
    enumName: 'webhook_event_status',
    default: WebhookEventStatus.RECEIVED,
  })
  status: WebhookEventStatus;

  @Column({ type: 'text', nullable: true })
  error: string | null;

  @Column({ name: 'processed_at', type: 'timestamptz', nullable: true })
  processedAt: Date | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;
}

export default WebhookEvent;
