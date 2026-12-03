import { inject, injectable } from 'inversify';
import { EntityManager } from 'typeorm';
import Types from '@common/container/types';
import { JsonObject } from '@common/infra/typeorm/JsonObject';
import { IDatabaseProvider } from '@common/providers/DatabaseProvider/IDatabaseProvider';
import { IWebhookEventRepository } from '@modules/webhook/repositories/IWebhookEventRepository';
import WebhookEvent, { WebhookEventStatus } from '../entities/WebhookEvent';

@injectable()
class WebhookEventRepository implements IWebhookEventRepository {
  constructor(@inject(Types.DatabaseProvider) private readonly db: IDatabaseProvider) {}

  async register(
    data: { provider: string; eventId: string; eventType: string; payload: JsonObject },
    manager: EntityManager,
  ): Promise<string | null> {
    // a deduplicacao e garantida pelo indice unico, inclusive sob concorrencia
    const result = await this.db
      .getRepository(WebhookEvent, manager)
      .createQueryBuilder()
      .insert()
      .into(WebhookEvent)
      .values(data)
      .orIgnore()
      .returning(['id'])
      .execute();
    return (result.raw[0]?.id as string | undefined) ?? null;
  }

  async finish(
    id: string,
    status: WebhookEventStatus,
    detail: string | null,
    manager: EntityManager,
  ): Promise<void> {
    await this.db
      .getRepository(WebhookEvent, manager)
      .update({ id }, { status, error: detail, processedAt: new Date() });
  }
}

export default WebhookEventRepository;
