import { Router } from 'express';
import AppContainer, { Types } from '@common/container';
import ProductRoutes from '@modules/product/infra/http/routes/ProductRoutes';
import OrderRoutes from '@modules/order/infra/http/routes/OrderRoutes';
import PaymentRoutes from '@modules/payment/infra/http/routes/PaymentRoutes';
import WebhookRoutes from '@modules/webhook/infra/http/routes/WebhookRoutes';
import AuthRoutes from '@modules/auth/infra/http/routes/AuthRoutes';
import OpsRoutes from '@modules/payment/infra/http/routes/OpsRoutes';
import { IDatabaseProvider } from '@common/providers/DatabaseProvider/IDatabaseProvider';
import { IQueueProvider } from '@common/providers/QueueProvider/IQueueProvider';
import GatewayHealthService from '@common/providers/PaymentGatewayProvider/GatewayHealthService';

const v1 = Router();

v1.get('/health', async (_req, res) => {
  const health = AppContainer.get(GatewayHealthService);
  const [database, gateway] = await Promise.all([
    AppContainer.get<IDatabaseProvider>(Types.DatabaseProvider).ping(),
    health.check(),
  ]);
  const queue = AppContainer.get<IQueueProvider>(Types.QueueProvider).ping();

  // banco e fila sao essenciais (503). Com o gateway fora a API segue aceitando pagamentos:
  // eles ficam estacionados e sao reprocessados quando o gateway volta (status degraded, HTTP 200)
  const essential = database && queue;
  const status = !essential ? 'down' : gateway.healthy ? 'ok' : 'degraded';
  res.status(essential ? 200 : 503).json({
    status,
    checks: {
      database: { status: database ? 'up' : 'down' },
      queue: { status: queue ? 'up' : 'down' },
      gateway: {
        status: gateway.healthy ? 'up' : 'down',
        provider: health.name,
        circuit: health.circuit().state,
        latencyMs: gateway.latencyMs,
        httpStatus: gateway.httpStatus,
        error: gateway.error,
        checkedAt: gateway.checkedAt,
      },
    },
  });
});

v1.use('/auth', AuthRoutes);
v1.use('/products', ProductRoutes);
v1.use('/orders', OrderRoutes);
v1.use('/payments', PaymentRoutes);
v1.use('/webhooks', WebhookRoutes);
v1.use('/ops', OpsRoutes);

export default v1;
