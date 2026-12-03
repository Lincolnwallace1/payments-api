import { Router } from 'express';
import AppContainer, { Types } from '@common/container';
import ProductRoutes from '@modules/product/infra/http/routes/ProductRoutes';
import OrderRoutes from '@modules/order/infra/http/routes/OrderRoutes';
import PaymentRoutes from '@modules/payment/infra/http/routes/PaymentRoutes';
import WebhookRoutes from '@modules/webhook/infra/http/routes/WebhookRoutes';
import AuthRoutes from '@modules/auth/infra/http/routes/AuthRoutes';
import { IDatabaseProvider } from '@common/providers/DatabaseProvider/IDatabaseProvider';
import { IQueueProvider } from '@common/providers/QueueProvider/IQueueProvider';

const v1 = Router();

v1.get('/health', async (_req, res) => {
  const database = await AppContainer.get<IDatabaseProvider>(Types.DatabaseProvider).ping();
  const queue = AppContainer.get<IQueueProvider>(Types.QueueProvider).ping();
  const healthy = database && queue;
  res.status(healthy ? 200 : 503).json({ status: healthy ? 'ok' : 'degraded', checks: { database, queue } });
});

v1.use('/auth', AuthRoutes);
v1.use('/products', ProductRoutes);
v1.use('/orders', OrderRoutes);
v1.use('/payments', PaymentRoutes);
v1.use('/webhooks', WebhookRoutes);

export default v1;
