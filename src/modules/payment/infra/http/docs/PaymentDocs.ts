import { BearerSecurity, errorResponse, fromZod, jsonBody, jsonResponse, ref } from '@docs/helpers';
import { paginated } from '@docs/components';
import { CreatePaymentSchema } from '@modules/payment/useCases/CreatePayment/CreatePaymentSchema';
import { PaymentActionSchema } from '@modules/payment/useCases/CancelPayment/CancelPaymentSchema';

const paymentExample = {
  id: '5d82a6f0-5a48-4677-88f8-53dd5e336e18',
  orderId: 'a7162445-3c1b-4f0e-9d2a-6b5c4d3e2f1a',
  userId: 'c42d54b6-779a-4526-91ab-0e89b2c160c8',
  status: 'created',
  method: 'pix',
  amountCents: 4990,
  currency: 'BRL',
  pix: null,
  gateway: { provider: 'juntosefaz', paymentId: null, status: null },
  failure: null,
  attempts: 0,
  idempotencyKey: 'pedido-a7162445-1',
  processedAt: null,
  createdAt: '2026-12-03T12:00:00.000Z',
  updatedAt: '2026-12-03T12:00:00.000Z',
};

const location = { Location: { schema: { type: 'string' }, description: 'URL para consultar o pagamento' } };
const actionBody = { ...jsonBody(fromZod(PaymentActionSchema)), required: false };

export const PaymentPaths = {
  '/payments': {
    post: {
      tags: ['Payments'],
      summary: 'Criar pagamento (PIX)',
      description: [
        'Cria o pagamento de um pedido `pending_payment` do usuario. O valor vem do pedido.',
        '',
        '**Processamento assincrono:** a API grava o pagamento (`created`), publica na fila RabbitMQ e responde **202**.',
        'O worker envia ao gateway Juntos Se Faz e atualiza o status (`pending`, `approved`, `declined` ou `failed`).',
        'Consulte `GET /payments/{id}` para acompanhar.',
        '',
        '**Idempotencia:** o header `Idempotency-Key` e obrigatorio. Repetir a requisicao com a mesma chave e o mesmo corpo',
        'retorna o pagamento existente (200, header `Idempotent-Replayed: true`) sem cobrar de novo.',
        '',
        '**simulate** (opcional): o sandbox do gateway permite escolher o resultado da transacao. Aceito somente com',
        '`GATEWAY_SIMULATION_ENABLED=true` (ambiente de testes); caso contrario retorna 422.',
      ].join('\n'),
      security: BearerSecurity,
      parameters: [{ $ref: '#/components/parameters/IdempotencyKey' }],
      requestBody: jsonBody(fromZod(CreatePaymentSchema), {
        aprovado: {
          summary: 'PIX aprovado (simulado)',
          value: { orderId: 'a7162445-3c1b-4f0e-9d2a-6b5c4d3e2f1a', method: 'pix', simulate: 'approved' },
        },
        pendente: {
          summary: 'PIX pendente (aguarda webhook)',
          value: { orderId: 'a7162445-3c1b-4f0e-9d2a-6b5c4d3e2f1a', method: 'pix', simulate: 'pending' },
        },
        recusado: {
          summary: 'PIX recusado (simulado)',
          value: { orderId: 'a7162445-3c1b-4f0e-9d2a-6b5c4d3e2f1a', method: 'pix', simulate: 'declined' },
        },
      }),
      responses: {
        202: jsonResponse('Pagamento aceito para processamento', ref('Payment'), paymentExample, location),
        200: jsonResponse(
          'Replay idempotente: pagamento ja criado com esta chave',
          ref('Payment'),
          paymentExample,
          {
            ...location,
            'Idempotent-Replayed': { schema: { type: 'string', example: 'true' } },
          },
        ),
        400: errorResponse('Dados invalidos', [
          ['VALIDATION_ERROR', 'orderId'],
          ['VALIDATION_ERROR', 'Idempotency-Key'],
        ]),
        401: { $ref: '#/components/responses/Unauthorized' },
        404: errorResponse('Pedido inexistente ou de outro usuario', ['ORDER_NOT_FOUND']),
        409: errorResponse('Conflito', ['PAYMENT_ALREADY_ACTIVE', 'PAYMENT_IDEMPOTENCY_CONFLICT']),
        422: errorResponse('Pedido nao pagavel ou simulacao desabilitada', [
          'ORDER_NOT_PAYABLE',
          'PAYMENT_SIMULATION_DISABLED',
        ]),
      },
    },
    get: {
      tags: ['Payments'],
      summary: 'Historico de pagamentos com filtros',
      description: 'Clientes veem apenas os proprios pagamentos; admin ve todos. Ordenado do mais recente.',
      security: BearerSecurity,
      parameters: [
        { $ref: '#/components/parameters/Offset' },
        { $ref: '#/components/parameters/Limit' },
        {
          name: 'status',
          in: 'query',
          schema: { type: 'string', example: 'approved,refunded' },
          description: 'Um ou mais status separados por virgula',
        },
        { name: 'method', in: 'query', schema: { type: 'string', enum: ['pix'] } },
        { name: 'orderId', in: 'query', schema: { type: 'string', format: 'uuid' } },
        {
          name: 'from',
          in: 'query',
          schema: { type: 'string', format: 'date-time', example: '2026-12-01T00:00:00Z' },
          description: 'Criados a partir de',
        },
        {
          name: 'to',
          in: 'query',
          schema: { type: 'string', format: 'date-time', example: '2026-12-31T23:59:59Z' },
          description: 'Criados ate',
        },
      ],
      responses: {
        200: jsonResponse('Pagina de pagamentos', paginated('Payment')),
        400: errorResponse('Filtros invalidos', [['VALIDATION_ERROR', 'status.0']]),
        401: { $ref: '#/components/responses/Unauthorized' },
      },
    },
  },
  '/payments/{id}': {
    get: {
      tags: ['Payments'],
      summary: 'Consultar pagamento',
      description:
        'Retorna o pagamento com o historico de transicoes (`events`). Admin recebe tambem `gatewayAttempts`.',
      security: BearerSecurity,
      parameters: [{ $ref: '#/components/parameters/IdPath' }],
      responses: {
        200: jsonResponse('Pagamento', ref('PaymentDetail'), {
          ...paymentExample,
          status: 'approved',
          pix: { code: 'SIMULATED_PIX_NOT_PAYABLE_payments_a39415c447ce8ab3' },
          gateway: { provider: 'juntosefaz', paymentId: 'payments_a39415c447ce8ab3', status: 'approved' },
          attempts: 1,
          processedAt: '2026-12-03T12:00:01.000Z',
          events: [
            {
              from: null,
              to: 'created',
              source: 'api',
              reason: 'payment_requested',
              createdAt: '2026-12-03T12:00:00.000Z',
            },
            {
              from: 'created',
              to: 'processing',
              source: 'worker',
              reason: 'attempt_1',
              createdAt: '2026-12-03T12:00:00.500Z',
            },
            {
              from: 'processing',
              to: 'approved',
              source: 'worker',
              reason: 'gateway_response',
              createdAt: '2026-12-03T12:00:01.000Z',
            },
          ],
        }),
        400: errorResponse('Id invalido', [['VALIDATION_ERROR', 'id']]),
        401: { $ref: '#/components/responses/Unauthorized' },
        404: errorResponse('Pagamento inexistente ou de outro usuario', ['PAYMENT_NOT_FOUND']),
      },
    },
  },
  '/payments/{id}/cancel': {
    post: {
      tags: ['Payments'],
      summary: 'Cancelar pagamento',
      description: [
        '- `created`, `retrying` ou `parked` **sem nenhum envio ao gateway**: cancela localmente.',
        '- Ja enviado com resultado ainda incerto: 409 `PAYMENT_OUTCOME_UNKNOWN` (o gateway pode ter cobrado).',
        '- `pending`: reserva `cancelling`, cancela no gateway e confirma; se o gateway falhar, a reserva e desfeita.',
        '',
        'O pedido volta a aceitar pagamento.',
      ].join('\n'),
      security: BearerSecurity,
      parameters: [{ $ref: '#/components/parameters/IdPath' }],
      requestBody: actionBody,
      responses: {
        200: jsonResponse('Pagamento cancelado', ref('Payment')),
        401: { $ref: '#/components/responses/Unauthorized' },
        404: errorResponse('Pagamento inexistente ou de outro usuario', ['PAYMENT_NOT_FOUND']),
        409: errorResponse('Estado nao permite cancelamento', [
          'PAYMENT_INVALID_TRANSITION',
          'PAYMENT_OUTCOME_UNKNOWN',
          'PAYMENT_OPERATION_IN_PROGRESS',
          'PAYMENT_CONCURRENT_UPDATE',
        ]),
        502: errorResponse('Falha no gateway', ['GATEWAY_UNAVAILABLE', 'GATEWAY_REJECTED']),
      },
    },
  },
  '/payments/{id}/refund': {
    post: {
      tags: ['Payments'],
      summary: 'Estornar pagamento (admin)',
      description:
        'Estorno total de um pagamento `approved`. O estado `refunding` e reservado antes de chamar o gateway: ' +
        'requisicoes simultaneas recebem 409 e nunca geram dois estornos. O pedido passa para `refunded`.',
      security: BearerSecurity,
      parameters: [{ $ref: '#/components/parameters/IdPath' }],
      requestBody: actionBody,
      responses: {
        200: jsonResponse('Pagamento estornado', ref('Payment')),
        401: { $ref: '#/components/responses/Unauthorized' },
        403: { $ref: '#/components/responses/Forbidden' },
        404: errorResponse('Pagamento inexistente', ['PAYMENT_NOT_FOUND']),
        409: errorResponse('Somente pagamentos aprovados / estorno em andamento', [
          'PAYMENT_INVALID_TRANSITION',
          'PAYMENT_OPERATION_IN_PROGRESS',
          'PAYMENT_CONCURRENT_UPDATE',
        ]),
        502: errorResponse('Falha no gateway', ['GATEWAY_UNAVAILABLE', 'GATEWAY_REJECTED']),
      },
    },
  },
};
