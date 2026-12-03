import { Router } from 'express';
import WebhookSignatureMiddleware from '../middlewares/WebhookSignatureMiddleware';
import WebhookController from '../controllers/WebhookController';

const WebhookRouter = Router();
const webhookController = new WebhookController();

WebhookRouter.post('/juntosefaz', WebhookSignatureMiddleware, webhookController.juntosefaz);

export default WebhookRouter;
