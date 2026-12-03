import { Router } from 'express';
import AppContainer, { Types } from '@common/container';
import AuthRoutes from '@modules/auth/infra/http/routes/AuthRoutes';
import { IDatabaseProvider } from '@common/providers/DatabaseProvider/IDatabaseProvider';

const v1 = Router();

v1.get('/health', async (_req, res) => {
  const database = await AppContainer.get<IDatabaseProvider>(Types.DatabaseProvider).ping();
  const healthy = database;
  res.status(healthy ? 200 : 503).json({ status: healthy ? 'ok' : 'degraded', checks: { database } });
});

v1.use('/auth', AuthRoutes);

export default v1;
