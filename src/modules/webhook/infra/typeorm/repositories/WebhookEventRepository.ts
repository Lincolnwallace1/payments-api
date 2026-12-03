import { inject, injectable } from 'inversify';
import Types from '@common/container/types';
import { JsonObject } from '@common/infra/typeorm/JsonObject';
import { IDatabaseProvider } from '@common/providers/DatabaseProvider/IDatabaseProvider';
import { IWebhookEventRepository } from '@modules/webhook/repositories/IWebhookEventRepository';
import WebhookEvent, { WebhookEventStatus } from '../entities/WebhookEvent';

@injectable()
class WebhookEventRepository implements IWebhookEventRepository {
  constructor(@inject(Types.DatabaseProvider) private readonly db: IDatabaseProvider) {}

  private get repo() {
    return this.db.getRepository(WebhookEvent);
  }

  async register(data: {
    provider: string;
    eventId: string;
    eventType: string;
    payload: JsonObject;
  }): Promise<WebhookEvent | null> {
    // ON CONFLICT DO NOTHING: a deduplicacao e garantida pelo indice unico, inclusive sob concorrencia
    const result = await this.repo
      .createQueryBuilder()
      .insert()
      .into(WebhookEvent)
      .values(data)
      .orIgnore()
      .returning(['id'])
      .execute();
    const id = result.raw[0]?.id as string | undefined;
    return id ? this.repo.findOneBy({ id }) : null;
  }

  findByEventId(provider: string, eventId: string): Promise<WebhookEvent | null> {
    return this.repo.findOneBy({ provider, eventId });
  }

  async finish(id: string, status: WebhookEventStatus, error: string | null = null): Promise<void> {
    await this.repo.update({ id }, { status, error, processedAt: new Date() });
  }
}

export default WebhookEventRepository;
