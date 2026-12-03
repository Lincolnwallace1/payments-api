import { errorResponse, fromZod, jsonBody, jsonResponse } from '@docs/helpers';
import { ReceiveJuntosWebhookSchema } from '@modules/webhook/useCases/ReceiveJuntosWebhook/ReceiveJuntosWebhookSchema';

export const WebhookPaths = {
  '/webhooks/juntosefaz': {
    post: {
      tags: ['Webhooks'],
      summary: 'Receber notificacao do gateway',
      description: [
        'Atualiza o status de um pagamento a partir de um evento do gateway.',
        '',
        '**Autenticacao por assinatura (HMAC-SHA256):**',
        '- `X-Webhook-Timestamp`: unix timestamp em segundos (tolerancia de 5 min, contra replay)',
        '- `X-Webhook-Signature`: `sha256=` + HMAC-SHA256(`WEBHOOK_SECRET`, `"<timestamp>.<corpo bruto>"`)',
        '',
        '**Idempotencia:** cada `id` de evento e processado uma unica vez; reenvios retornam `duplicate`.',
        'Eventos incompativeis com o estado atual sao registrados e retornam `ignored`.',
        '',
        'Para testar localmente: `pnpm webhook:send <paymentId> payment.approved` (gera a assinatura).',
      ].join('\n'),
      parameters: [
        {
          name: 'X-Webhook-Timestamp',
          in: 'header',
          required: true,
          schema: { type: 'string', example: '1796299200' },
        },
        {
          name: 'X-Webhook-Signature',
          in: 'header',
          required: true,
          schema: { type: 'string', example: 'sha256=5d41402abc4b2a76b9719d911017c592...' },
        },
      ],
      requestBody: jsonBody(fromZod(ReceiveJuntosWebhookSchema), {
        aprovado: {
          summary: 'Pagamento aprovado',
          value: {
            id: 'evt_7f3c2a1b',
            type: 'payment.approved',
            created_at: '2026-12-03T12:05:00.000Z',
            data: {
              id: 'payments_92002706497d6ac3',
              reference: '5d82a6f0-5a48-4677-88f8-53dd5e336e18',
              status: 'approved',
            },
          },
        },
      }),
      responses: {
        200: jsonResponse(
          'Evento recebido (processed, ignored ou duplicate)',
          {
            type: 'object',
            properties: {
              received: { type: 'boolean' },
              eventId: { type: 'string' },
              status: { type: 'string', enum: ['processed', 'ignored', 'duplicate'] },
              detail: { type: 'string' },
            },
          },
          { received: true, eventId: 'evt_7f3c2a1b', status: 'processed' },
        ),
        400: errorResponse('Payload invalido', [['VALIDATION_ERROR', 'type']]),
        401: errorResponse('Assinatura invalida ou expirada', ['WEBHOOK_INVALID_SIGNATURE']),
        500: { $ref: '#/components/responses/InternalError' },
      },
    },
  },
};
