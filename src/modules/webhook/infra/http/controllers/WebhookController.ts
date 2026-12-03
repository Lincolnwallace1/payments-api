import { Request, Response } from 'express';
import AppContainer from '@common/container';
import { parse } from '@common/infra/http/helpers/parse';
import {
  ReceiveJuntosWebhookSchema,
  ReceiveJuntosWebhookService,
} from '@modules/webhook/useCases/ReceiveJuntosWebhook';

class WebhookController {
  async juntosefaz(req: Request, res: Response) {
    const data = await parse(ReceiveJuntosWebhookSchema.parseAsync(req.body));
    const result = await AppContainer.get(ReceiveJuntosWebhookService).execute(data);
    // 200 tambem para duplicados/ignorados: o gateway nao deve reenviar
    res.status(200).json({ received: true, ...result });
  }
}

export default WebhookController;
