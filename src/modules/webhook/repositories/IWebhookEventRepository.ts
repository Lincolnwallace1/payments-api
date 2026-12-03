import { JsonObject } from '@common/infra/typeorm/JsonObject';
import WebhookEvent, { WebhookEventStatus } from '@modules/webhook/infra/typeorm/entities/WebhookEvent';

export interface IWebhookEventRepository {
  // insere o evento; retorna null se (provider, event_id) ja existir
  register(data: {
    provider: string;
    eventId: string;
    eventType: string;
    payload: JsonObject;
  }): Promise<WebhookEvent | null>;
  findByEventId(provider: string, eventId: string): Promise<WebhookEvent | null>;
  finish(id: string, status: WebhookEventStatus, error?: string | null): Promise<void>;
}
