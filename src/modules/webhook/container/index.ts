import { ContainerModule } from 'inversify';
import Types from '@common/container/types';
import { IWebhookEventRepository } from '@modules/webhook/repositories/IWebhookEventRepository';
import WebhookEventRepository from '@modules/webhook/infra/typeorm/repositories/WebhookEventRepository';

const WebhookContainer = new ContainerModule(({ bind }) => {
  bind<IWebhookEventRepository>(Types.WebhookEventRepository).to(WebhookEventRepository).inSingletonScope();
});

export default WebhookContainer;
