import { BearerSecurity, jsonResponse } from './helpers';

export const OpsPaths = {
  '/ops/stats': {
    get: {
      tags: ['Health'],
      summary: 'Visao operacional (admin)',
      description:
        'Para monitoramento e alertas: pagamentos por status com a idade do mais antigo (backlog parado), ' +
        'profundidade da fila principal e da DLQ, e estado do circuit breaker do gateway.',
      security: BearerSecurity,
      responses: {
        200: jsonResponse(
          'Estatisticas',
          {
            type: 'object',
            properties: {
              payments: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    status: { type: 'string' },
                    count: { type: 'integer' },
                    oldestAgeSeconds: { type: ['integer', 'null'] },
                  },
                },
              },
              queues: {
                type: ['array', 'null'],
                items: {
                  type: 'object',
                  properties: {
                    queue: { type: 'string' },
                    messages: { type: 'integer' },
                    consumers: { type: 'integer' },
                  },
                },
              },
              gateway: {
                type: 'object',
                properties: {
                  provider: { type: 'string' },
                  circuit: { type: 'string', enum: ['closed', 'open', 'half_open'] },
                  consecutiveFailures: { type: 'integer' },
                },
              },
              generatedAt: { type: 'string', format: 'date-time' },
            },
          },
          {
            payments: [
              { status: 'approved', count: 1520, oldestAgeSeconds: 86400 },
              { status: 'parked', count: 3, oldestAgeSeconds: 42 },
            ],
            queues: [
              { queue: 'payments.process', messages: 0, consumers: 6 },
              { queue: 'payments.process.dlq', messages: 0, consumers: 0 },
            ],
            gateway: { provider: 'juntosefaz', circuit: 'closed', consecutiveFailures: 0 },
            generatedAt: '2026-12-03T12:00:00.000Z',
          },
        ),
        401: { $ref: '#/components/responses/Unauthorized' },
        403: { $ref: '#/components/responses/Forbidden' },
      },
    },
  },
};
