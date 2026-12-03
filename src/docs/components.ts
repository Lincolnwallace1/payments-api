import { errorResponse, ref } from './helpers';

const uuid = { type: 'string', format: 'uuid' };
const dateTime = { type: 'string', format: 'date-time' };
const cents = { type: 'integer', description: 'Valor em centavos (ex.: 4990 = R$ 49,90)' };

const PAYMENT_STATUS = [
  'created',
  'processing',
  'retrying',
  'parked',
  'pending',
  'approved',
  'declined',
  'failed',
  'cancelling',
  'cancelled',
  'expired',
  'refunding',
  'refunded',
];

export const schemas = {
  Error: {
    type: 'object',
    required: ['success', 'status', 'timestamp', 'errors'],
    properties: {
      success: { type: 'boolean', example: false },
      status: { type: 'integer', example: 400 },
      timestamp: dateTime,
      errors: {
        type: 'array',
        items: {
          type: 'object',
          required: ['code', 'status', 'title', 'detail'],
          properties: {
            code: { type: 'string', example: 'VALIDATION_ERROR' },
            status: { type: 'integer', example: 400 },
            title: { type: 'string' },
            detail: { type: 'string' },
            field: { type: 'string', description: 'Campo invalido (erros de validacao)' },
          },
        },
      },
    },
  },
  PaginationMetadata: {
    type: 'object',
    properties: {
      offset: { type: 'integer', example: 0 },
      limit: { type: 'integer', example: 20 },
      items: { type: 'integer', description: 'Registros nesta pagina', example: 1 },
      total: { type: 'integer', description: 'Total de registros com os filtros', example: 1 },
    },
  },
  User: {
    type: 'object',
    properties: {
      id: uuid,
      name: { type: 'string', example: 'Maria Silva' },
      email: { type: 'string', format: 'email', example: 'maria@email.com' },
      role: { type: 'string', enum: ['customer', 'admin'] },
      createdAt: dateTime,
    },
  },
  Token: {
    type: 'object',
    properties: {
      accessToken: { type: 'string', example: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...' },
      tokenType: { type: 'string', example: 'Bearer' },
      expiresIn: { type: 'string', example: '1h' },
    },
  },
  Product: {
    type: 'object',
    properties: {
      id: uuid,
      name: { type: 'string', example: 'E-book: Node.js na Pratica' },
      description: { type: ['string', 'null'], example: 'E-book em PDF com 320 paginas.' },
      priceCents: { ...cents, example: 4990 },
      currency: { type: 'string', example: 'BRL' },
      active: { type: 'boolean' },
      createdAt: dateTime,
      updatedAt: dateTime,
    },
  },
  Order: {
    type: 'object',
    properties: {
      id: uuid,
      userId: uuid,
      status: { type: 'string', enum: ['pending_payment', 'paid', 'cancelled', 'refunded'] },
      totalCents: { ...cents, example: 9980 },
      currency: { type: 'string', example: 'BRL' },
      items: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            id: uuid,
            productId: uuid,
            quantity: { type: 'integer', example: 2 },
            unitPriceCents: { ...cents, description: 'Preco do produto no momento da compra', example: 4990 },
            totalCents: { ...cents, example: 9980 },
          },
        },
      },
      createdAt: dateTime,
      updatedAt: dateTime,
    },
  },
  Payment: {
    type: 'object',
    properties: {
      id: uuid,
      orderId: uuid,
      userId: uuid,
      status: {
        type: 'string',
        enum: PAYMENT_STATUS,
        description:
          'created: aceito, ainda nao enviado ao gateway | processing: chamada ao gateway em andamento | ' +
          'retrying: ja enviado, aguardando nova tentativa (resultado ainda incerto) | parked: gateway fora do ar, aguardando recuperacao | ' +
          'pending: PIX gerado, aguardando pagamento | approved | declined | failed | ' +
          'cancelling / refunding: cancelamento ou estorno em andamento no gateway | cancelled | expired | refunded',
      },
      method: { type: 'string', enum: ['pix'] },
      amountCents: { ...cents, example: 9980 },
      currency: { type: 'string', example: 'BRL' },
      pix: {
        type: ['object', 'null'],
        properties: {
          code: { type: 'string', example: 'SIMULATED_PIX_NOT_PAYABLE_payments_0123456789abcdef' },
        },
      },
      gateway: {
        type: 'object',
        properties: {
          provider: { type: 'string', example: 'juntosefaz' },
          paymentId: { type: ['string', 'null'], example: 'payments_0123456789abcdef' },
          status: { type: ['string', 'null'], example: 'approved' },
        },
      },
      failure: {
        type: ['object', 'null'],
        properties: {
          code: {
            type: 'string',
            example: 'GATEWAY_REJECTED',
            description:
              'GATEWAY_REJECTED | GATEWAY_FAILED | GATEWAY_RETRIES_EXHAUSTED | GATEWAY_ATTEMPTS_LIMIT | ' +
              'GATEWAY_UNAVAILABLE (estacionado aguardando o gateway voltar) | GATEWAY_UNAVAILABLE_TIMEOUT',
          },
          message: { type: 'string' },
        },
      },
      attempts: { type: 'integer', description: 'Total de envios ao gateway', example: 1 },
      expiresAt: {
        type: ['string', 'null'],
        format: 'date-time',
        description: 'Validade do PIX (pagamentos pending vencidos sao expirados automaticamente)',
      },
      idempotencyKey: { type: 'string', example: 'pedido-123-tentativa-1' },
      processedAt: { type: ['string', 'null'], format: 'date-time' },
      createdAt: dateTime,
      updatedAt: dateTime,
    },
  },
  PaymentEvent: {
    type: 'object',
    properties: {
      from: { type: ['string', 'null'], enum: [...PAYMENT_STATUS, null] },
      to: { type: 'string', enum: PAYMENT_STATUS },
      source: { type: 'string', enum: ['api', 'worker', 'webhook', 'admin', 'sweeper'] },
      reason: { type: ['string', 'null'], example: 'gateway_response' },
      createdAt: dateTime,
    },
  },
  GatewayAttempt: {
    type: 'object',
    properties: {
      operation: { type: 'string', enum: ['create', 'cancel', 'refund'] },
      attempt: { type: 'integer', example: 1 },
      httpStatus: { type: ['integer', 'null'], example: 201 },
      errorCode: { type: ['string', 'null'], example: null },
      durationMs: { type: 'integer', example: 312 },
      createdAt: dateTime,
    },
  },
  PaymentDetail: {
    allOf: [
      ref('Payment'),
      {
        type: 'object',
        properties: {
          events: {
            type: 'array',
            items: ref('PaymentEvent'),
            description: 'Historico de transicoes de estado',
          },
          gatewayAttempts: {
            type: 'array',
            items: ref('GatewayAttempt'),
            description: 'Chamadas ao gateway (somente admin)',
          },
        },
      },
    ],
  },
};

export const responses = {
  Unauthorized: errorResponse('Token ausente, invalido ou expirado', [
    'AUTH_TOKEN_MISSING',
    'AUTH_TOKEN_INVALID',
  ]),
  Forbidden: errorResponse('Usuario sem permissao (requer admin)', ['AUTH_FORBIDDEN']),
  InternalError: errorResponse('Erro inesperado', ['NOT_MAPPED_ERROR']),
};

export const parameters = {
  IdPath: { name: 'id', in: 'path', required: true, schema: uuid, description: 'Identificador (UUID)' },
  Offset: {
    name: 'offset',
    in: 'query',
    schema: { type: 'integer', minimum: 0, default: 0 },
    description: 'Registros a pular',
  },
  Limit: {
    name: 'limit',
    in: 'query',
    schema: { type: 'integer', minimum: 1, maximum: 100, default: 20 },
    description: 'Tamanho da pagina',
  },
  IdempotencyKey: {
    name: 'Idempotency-Key',
    in: 'header',
    required: true,
    schema: { type: 'string', minLength: 8, maxLength: 120, pattern: '^[A-Za-z0-9_\\-:.]+$' },
    example: 'pedido-123-tentativa-1',
    description:
      'Chave unica por tentativa de pagamento. Reenviar a mesma chave com o mesmo corpo retorna o pagamento ja criado (200); ' +
      'com corpo diferente retorna 409.',
  },
};

export const paginated = (item: string) => ({
  type: 'object',
  properties: { records: { type: 'array', items: ref(item) }, metadata: ref('PaginationMetadata') },
});
