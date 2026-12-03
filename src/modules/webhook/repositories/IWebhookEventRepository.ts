import { EntityManager } from 'typeorm';
import { JsonObject } from '@common/infra/typeorm/JsonObject';
import { WebhookEventStatus } from '@modules/webhook/infra/typeorm/entities/WebhookEvent';

export interface IWebhookEventRepository {
  /**
   * Insere o evento (ON CONFLICT DO NOTHING) e retorna seu id, ou null se (provider, event_id) ja existir.
   * Dentro de uma transacao, uma entrega concorrente do mesmo evento espera o commit desta.
   */
  register(
    data: { provider: string; eventId: string; eventType: string; payload: JsonObject },
    manager: EntityManager,
  ): Promise<string | null>;
  finish(
    id: string,
    status: WebhookEventStatus,
    detail: string | null,
    manager: EntityManager,
  ): Promise<void>;
}
