import { Router } from 'express';
import AppContainer, { Types } from '@common/container';
import ProductRoutes from '@modules/product/infra/http/routes/ProductRoutes';
import OrderRoutes from '@modules/order/infra/http/routes/OrderRoutes';
import AuthRoutes from '@modules/auth/infra/http/routes/AuthRoutes';
import { IDatabaseProvider } from '@common/providers/DatabaseProvider/IDatabaseProvider';

const v1 = Router();

v1.get('/health', async (_req, res) => {
  const database = await AppContainer.get<IDatabaseProvider>(Types.DatabaseProvider).ping();
  const healthy = database;
  res.status(healthy ? 200 : 503).json({ status: healthy ? 'ok' : 'degraded', checks: { database } });
});

v1.use('/auth', AuthRoutes);
v1.use('/products', ProductRoutes);
v1.use('/orders', OrderRoutes);

export default v1;
