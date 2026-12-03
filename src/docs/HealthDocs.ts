import { jsonResponse } from './helpers';

const check = { type: 'object', properties: { status: { type: 'string', enum: ['up', 'down'] } } };

const healthSchema = {
  type: 'object',
  properties: {
    status: { type: 'string', enum: ['ok', 'degraded', 'down'] },
    checks: {
      type: 'object',
      properties: {
        database: check,
        queue: check,
        gateway: {
          type: 'object',
          properties: {
            status: { type: 'string', enum: ['up', 'down'] },
            provider: { type: 'string' },
            circuit: {
              type: 'string',
              enum: ['closed', 'open', 'half_open'],
              description: 'Estado do circuit breaker deste processo',
            },
            latencyMs: { type: 'integer' },
            httpStatus: { type: ['integer', 'null'] },
            error: { type: ['string', 'null'] },
            checkedAt: { type: 'string', format: 'date-time' },
          },
        },
      },
    },
  },
};

export const HealthPaths = {
  '/health': {
    get: {
      tags: ['Health'],
      summary: 'Saude da API e dependencias',
      description: [
        'Verifica banco, fila e o gateway de pagamentos (sonda com cache de 30s para nao consumir o rate limit).',
        '- `ok`: tudo no ar',
        '- `degraded` (HTTP 200): gateway fora; a API segue aceitando pagamentos, que ficam estacionados e sao',
        '  reprocessados automaticamente quando o gateway volta',
        '- `down` (HTTP 503): banco ou fila indisponiveis',
      ].join('\n'),
      responses: {
        200: jsonResponse('Saudavel ou degradado', healthSchema, {
          status: 'degraded',
          checks: {
            database: { status: 'up' },
            queue: { status: 'up' },
            gateway: {
              status: 'down',
              provider: 'juntosefaz',
              latencyMs: 8,
              httpStatus: null,
              error: 'ECONNREFUSED',
              checkedAt: '2026-12-03T12:00:00.000Z',
            },
          },
        }),
        503: jsonResponse('Banco ou fila indisponiveis', healthSchema),
      },
    },
  },
};
