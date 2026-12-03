import { z } from 'zod';
import { inject, injectable } from 'inversify';
import Types from '@common/container/types';
import Logger from '@common/logs';
import { AppError } from '@common/errors';
import { IWebhookEventRepository } from '@modules/webhook/repositories/IWebhookEventRepository';
import { WebhookEventStatus } from '@modules/webhook/infra/typeorm/entities/WebhookEvent';
import { IPaymentRepository } from '@modules/payment/repositories/IPaymentRepository';
import PaymentTransitionService from '@modules/payment/services/PaymentTransitionService';
import { canTransition } from '@modules/payment/domain/PaymentStateMachine';
import { PaymentEventSource, PaymentStatus } from '@modules/payment/domain/PaymentStatus';
import { ReceiveJuntosWebhookSchema, WEBHOOK_EVENT_TYPES } from './ReceiveJuntosWebhookSchema';

const PROVIDER = 'juntosefaz';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const TARGET_STATUS: Record<(typeof WEBHOOK_EVENT_TYPES)[number], PaymentStatus> = {
  'payment.approved': PaymentStatus.APPROVED,
  'payment.declined': PaymentStatus.DECLINED,
  'payment.expired': PaymentStatus.EXPIRED,
  'payment.cancelled': PaymentStatus.CANCELLED,
  'payment.refunded': PaymentStatus.REFUNDED,
};

export interface IWebhookResult {
  eventId: string;
  status: 'processed' | 'ignored' | 'duplicate';
  detail?: string;
}

@injectable()
class ReceiveJuntosWebhookService {
  constructor(
    @inject(Types.WebhookEventRepository) private readonly webhookRepository: IWebhookEventRepository,
    @inject(Types.PaymentRepository) private readonly paymentRepository: IPaymentRepository,
    @inject(PaymentTransitionService) private readonly transition: PaymentTransitionService,
  ) {}

  public async execute(data: z.infer<typeof ReceiveJuntosWebhookSchema>): Promise<IWebhookResult> {
    let event = await this.webhookRepository.register({
      provider: PROVIDER,
      eventId: data.id,
      eventType: data.type,
      payload: data,
    });

    if (!event) {
      const existing = await this.webhookRepository.findByEventId(PROVIDER, data.id);
      // eventos que falharam podem ser reenviados pelo gateway e reprocessados
      if (!existing || existing.status !== WebhookEventStatus.FAILED) {
        Logger.info('webhook_duplicate', { eventId: data.id });
        return { eventId: data.id, status: 'duplicate' };
      }
      event = existing;
    }

    try {
      const result = await this.apply(data);
      await this.webhookRepository.finish(
        event.id,
        result.status === 'processed' ? WebhookEventStatus.PROCESSED : WebhookEventStatus.IGNORED,
        result.detail ?? null,
      );
      Logger.info('webhook_handled', { eventId: data.id, type: data.type, result: result.status });
      return result;
    } catch (err) {
      await this.webhookRepository.finish(event.id, WebhookEventStatus.FAILED, (err as Error).message);
      throw err;
    }
  }

  private async apply(data: z.infer<typeof ReceiveJuntosWebhookSchema>): Promise<IWebhookResult> {
    // busca pelo id do gateway; se o worker ainda nao gravou, usa a referencia (nosso id)
    let payment = await this.paymentRepository.findByGatewayId(data.data.id);
    if (!payment && data.data.reference && UUID.test(data.data.reference)) {
      payment = await this.paymentRepository.findById(data.data.reference);
    }
    if (!payment) return { eventId: data.id, status: 'ignored', detail: 'payment_not_found' };

    const to = TARGET_STATUS[data.type];
    if (payment.status === to) return { eventId: data.id, status: 'ignored', detail: 'already_in_status' };
    // eventos fora de ordem ou incompativeis sao registrados e ignorados (nao geram erro para o gateway)
    if (!canTransition(payment.status, to)) {
      return { eventId: data.id, status: 'ignored', detail: `invalid_transition_${payment.status}_to_${to}` };
    }

    try {
      await this.transition.execute(
        payment,
        to,
        { source: PaymentEventSource.WEBHOOK, reason: data.type, payload: { eventId: data.id } },
        { gatewayStatus: data.data.status ?? to, gatewayPaymentId: payment.gatewayPaymentId ?? data.data.id },
      );
    } catch (err) {
      // conflito de concorrencia: o gateway reenvia e o evento sera reprocessado (status failed)
      if (err instanceof AppError)
        throw new Error(`transition_conflict:${err.errors[0]?.code}`, { cause: err });
      throw err;
    }
    return { eventId: data.id, status: 'processed' };
  }
}

export default ReceiveJuntosWebhookService;
