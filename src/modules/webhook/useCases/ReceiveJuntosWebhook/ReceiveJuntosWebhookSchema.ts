import { z } from 'zod';

export const WEBHOOK_EVENT_TYPES = [
  'payment.approved',
  'payment.declined',
  'payment.expired',
  'payment.cancelled',
  'payment.refunded',
] as const;

export const ReceiveJuntosWebhookSchema = z.object({
  id: z.string().trim().min(1).max(120), // id unico do evento (chave de idempotencia)
  type: z.enum(WEBHOOK_EVENT_TYPES),
  created_at: z.iso.datetime().optional(),
  data: z.object({
    id: z.string().trim().min(1).max(120), // id do pagamento no gateway
    reference: z.string().trim().max(120).optional(), // nosso payment.id enviado na criacao
    status: z.string().max(40).optional(),
  }),
});
