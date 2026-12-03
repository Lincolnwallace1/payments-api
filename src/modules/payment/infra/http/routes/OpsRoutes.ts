import { Router } from 'express';
import AppContainer from '@common/container';
import AuthenticationMiddleware from '@common/infra/http/middlewares/AuthenticationMiddleware';
import { GetOperationalStatsService } from '@modules/payment/useCases/GetOperationalStats';

const OpsRouter = Router();

OpsRouter.get('/stats', AuthenticationMiddleware('ADMIN'), async (_req, res) => {
  res.json(await AppContainer.get(GetOperationalStatsService).execute());
});

export default OpsRouter;
