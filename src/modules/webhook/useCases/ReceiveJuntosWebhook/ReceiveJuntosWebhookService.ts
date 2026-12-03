import { z } from 'zod';
import { inject, injectable } from 'inversify';
import { EntityManager } from 'typeorm';
import Types from '@common/container/types';
import Logger from '@common/logs';
import { AppError } from '@common/errors';
import { IDatabaseProvider } from '@common/providers/DatabaseProvider/IDatabaseProvider';
import { IWebhookEventRepository } from '@modules/webhook/repositories/IWebhookEventRepository';
import { WebhookEventStatus } from '@modules/webhook/infra/typeorm/entities/WebhookEvent';
import { IPaymentRepository } from '@modules/payment/repositories/IPaymentRepository';
import PaymentTransitionService from '@modules/payment/services/PaymentTransitionService';
import { canTransition, isTerminal } from '@modules/payment/domain/PaymentStateMachine';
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

type WebhookData = z.infer<typeof ReceiveJuntosWebhookSchema>;

export interface IWebhookResult {
  eventId: string;
  status: 'processed' | 'ignored' | 'duplicate';
  detail?: string;
}

/**
 * Registro do evento, transicao do pagamento e resultado acontecem em UMA transacao:
 * se qualquer passo falhar, tudo e desfeito e o reenvio do gateway e processado normalmente.
 * Eventos ja registrados retornam `duplicate` (idempotencia pelo indice unico).
 */
@injectable()
class ReceiveJuntosWebhookService {
  constructor(
    @inject(Types.DatabaseProvider) private readonly db: IDatabaseProvider,
    @inject(Types.WebhookEventRepository) private readonly webhookRepository: IWebhookEventRepository,
    @inject(Types.PaymentRepository) private readonly paymentRepository: IPaymentRepository,
    @inject(PaymentTransitionService) private readonly transition: PaymentTransitionService,
  ) {}

  public async execute(data: WebhookData): Promise<IWebhookResult> {
    const result = await this.db.transaction(async (manager) => {
      const eventRowId = await this.webhookRepository.register(
        { provider: PROVIDER, eventId: data.id, eventType: data.type, payload: data },
        manager,
      );
      if (!eventRowId) return { eventId: data.id, status: 'duplicate' } as IWebhookResult;

      const outcome = await this.apply(data, manager);
      await this.webhookRepository.finish(
        eventRowId,
        outcome.status === 'processed' ? WebhookEventStatus.PROCESSED : WebhookEventStatus.IGNORED,
        outcome.detail ?? null,
        manager,
      );
      return outcome;
    });
    Logger.info('webhook_handled', {
      eventId: data.id,
      type: data.type,
      result: result.status,
      detail: result.detail,
    });
    return result;
  }

  private async apply(data: WebhookData, manager: EntityManager): Promise<IWebhookResult> {
    // busca pelo id do gateway; se o worker ainda nao gravou, usa a referencia (nosso id)
    let payment = await this.paymentRepository.findByGatewayId(data.data.id, manager);
    if (!payment && data.data.reference && UUID.test(data.data.reference)) {
      payment = await this.paymentRepository.findById(data.data.reference, manager);
    }
    if (!payment) return { eventId: data.id, status: 'ignored', detail: 'payment_not_found' };

    const to = TARGET_STATUS[data.type];
    if (payment.status === to) return { eventId: data.id, status: 'ignored', detail: 'already_in_status' };

    if (!canTransition(payment.status, to)) {
      // cobranca confirmada para um pagamento ja encerrado: dinheiro recebido sem pedido pago
      if (to === PaymentStatus.APPROVED && isTerminal(payment.status)) {
        Logger.error('payment_approved_after_final_state', {
          paymentId: payment.id,
          status: payment.status,
          eventId: data.id,
          action: 'estorno manual necessario',
        });
        return { eventId: data.id, status: 'ignored', detail: `requires_refund_${payment.status}` };
      }
      return { eventId: data.id, status: 'ignored', detail: `invalid_transition_${payment.status}_to_${to}` };
    }

    try {
      await this.transition.execute(
        payment,
        to,
        { source: PaymentEventSource.WEBHOOK, reason: data.type, payload: { eventId: data.id } },
        {
          gatewayStatus: data.data.status ?? to,
          gatewayPaymentId: payment.gatewayPaymentId ?? data.data.id,
          ...(to === PaymentStatus.APPROVED && {
            failureCode: null,
            failureMessage: null,
            processedAt: new Date(),
          }),
        },
        manager,
      );
    } catch (err) {
      // conflito de concorrencia: a transacao inteira e desfeita e o reenvio sera processado
      if (err instanceof AppError)
        throw new Error(`transition_conflict:${err.errors[0]?.code}`, { cause: err });
      throw err;
    }
    return { eventId: data.id, status: 'processed' };
  }
}

export default ReceiveJuntosWebhookService;
