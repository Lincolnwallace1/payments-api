import { Router } from 'express';
import swaggerUi from 'swagger-ui-express';
import Config from '@config/index';
import { AuthPaths } from '@modules/auth/infra/http/docs/AuthDocs';
import { ProductPaths } from '@modules/product/infra/http/docs/ProductDocs';
import { OrderPaths } from '@modules/order/infra/http/docs/OrderDocs';
import { PaymentPaths } from '@modules/payment/infra/http/docs/PaymentDocs';
import { WebhookPaths } from '@modules/webhook/infra/http/docs/WebhookDocs';
import { parameters, responses, schemas } from './components';
import { HealthPaths } from './HealthDocs';
import { OpsPaths } from './OpsDocs';

export const OpenApiDocument = {
  openapi: '3.1.0',
  info: {
    title: 'Payments API',
    version: '1.0.0',
    description: [
      'API de uma loja de produtos digitais com pagamentos PIX integrados ao gateway **Juntos Se Faz** (sandbox).',
      '',
      '**Fluxo:** cadastro/login → criar pedido → criar pagamento (202) → worker processa no gateway → consultar status.',
      '',
      '**Autenticacao:** faca login em `POST /auth/login`, clique em **Authorize** e cole o `accessToken`.',
      '',
      '**Valores** sao sempre inteiros em centavos (`4990` = R$ 49,90).',
    ].join('\n'),
  },
  servers: [{ url: `${Config.api.host}/api/v1`, description: 'Servidor atual' }],
  tags: [
    { name: 'Auth', description: 'Cadastro e autenticacao (JWT)' },
    { name: 'Products', description: 'Catalogo de produtos digitais' },
    { name: 'Orders', description: 'Pedidos' },
    { name: 'Payments', description: 'Pagamentos PIX via Juntos Se Faz' },
    { name: 'Webhooks', description: 'Notificacoes do gateway' },
    { name: 'Health', description: 'Monitoramento' },
  ],
  paths: {
    ...AuthPaths,
    ...ProductPaths,
    ...OrderPaths,
    ...PaymentPaths,
    ...WebhookPaths,
    ...HealthPaths,
    ...OpsPaths,
  },
  components: {
    securitySchemes: {
      BearerAuth: {
        type: 'http',
        scheme: 'bearer',
        bearerFormat: 'JWT',
        description: 'Token de POST /auth/login',
      },
    },
    schemas,
    responses,
    parameters,
  },
};

export const DocsRouter = Router();
DocsRouter.get('/docs.json', (_req, res) => {
  res.json(OpenApiDocument);
});
DocsRouter.use(
  '/docs',
  swaggerUi.serve,
  swaggerUi.setup(OpenApiDocument, {
    customSiteTitle: 'Payments API - Docs',
    swaggerOptions: { persistAuthorization: true, displayRequestDuration: true },
  }),
);
