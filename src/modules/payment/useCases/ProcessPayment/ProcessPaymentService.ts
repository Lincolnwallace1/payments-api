import { inject, injectable } from 'inversify';
import Config from '@config/index';
import Types from '@common/container/types';
import Logger from '@common/logs';
import { AppError } from '@common/errors';
import TokenBucket from '@common/utils/TokenBucket';
import GatewayError from '@common/providers/PaymentGatewayProvider/GatewayError';
import GatewayHealthService from '@common/providers/PaymentGatewayProvider/GatewayHealthService';
import {
  GatewayPaymentStatus,
  IGatewayCallInfo,
  IPaymentGatewayProvider,
} from '@common/providers/PaymentGatewayProvider/IPaymentGatewayProvider';
import { IQueueProvider, Queues } from '@common/providers/QueueProvider/IQueueProvider';
import { IPaymentRepository } from '@modules/payment/repositories/IPaymentRepository';
import PaymentTransitionService from '@modules/payment/services/PaymentTransitionService';
import {
  GatewayOperation,
  PARKED_FAILURE_CODE,
  PaymentEventSource,
  PaymentStatus,
} from '@modules/payment/domain/PaymentStatus';
import Payment from '@modules/payment/infra/typeorm/entities/Payment';
import type { IProcessPaymentMessage } from '../CreatePayment';

// status devolvido pelo gateway na criacao -> nosso status
const STATUS_FROM_GATEWAY: Partial<Record<GatewayPaymentStatus, PaymentStatus>> = {
  pending: PaymentStatus.PENDING,
  approved: PaymentStatus.APPROVED,
  declined: PaymentStatus.DECLINED,
  failed: PaymentStatus.FAILED,
};

const rateLimiter = new TokenBucket(Config.gateway.rateLimitPerMin);

export const retryDelayMs = (attempt: number): number =>
  Math.min(Config.gateway.retryBaseDelayMs * 2 ** (attempt - 1), 5 * 60_000);

@injectable()
class ProcessPaymentService {
  constructor(
    @inject(Types.PaymentRepository) private readonly paymentRepository: IPaymentRepository,
    @inject(Types.PaymentGatewayProvider) private readonly gateway: IPaymentGatewayProvider,
    @inject(Types.QueueProvider) private readonly queue: IQueueProvider,
    @inject(PaymentTransitionService) private readonly transition: PaymentTransitionService,
    @inject(GatewayHealthService) private readonly gatewayHealth: GatewayHealthService,
  ) {}

  public async execute({ paymentId }: IProcessPaymentMessage): Promise<void> {
    const payment = await this.paymentRepository.findById(paymentId);
    if (!payment) {
      Logger.warn('payment_process_not_found', { paymentId });
      return;
    }
    // consumidor idempotente: mensagens duplicadas ou atrasadas sao descartadas
    if (payment.status !== PaymentStatus.CREATED) {
      Logger.info('payment_process_skipped', { paymentId, status: payment.status });
      return;
    }

    // circuito aberto: nao gasta tentativa nem rate limit; estaciona ate o gateway voltar
    if (this.gatewayHealth.isDown()) {
      await this.paymentRepository.update(payment.id, {
        failureCode: PARKED_FAILURE_CODE,
        failureMessage: 'Gateway indisponivel: aguardando recuperacao',
      });
      Logger.warn('payment_parked', { paymentId, reason: 'circuit_open' });
      return;
    }

    const attempt = payment.attempts + 1;
    const processing = await this.safeTransition(
      payment,
      PaymentStatus.PROCESSING,
      { source: PaymentEventSource.WORKER, reason: `attempt_${attempt}` },
      { attempts: attempt },
    );
    if (!processing) return;

    await rateLimiter.acquire();

    try {
      const result = await this.gateway.createPayment({
        reference: payment.id,
        amountCents: payment.amountCents,
        currency: payment.currency,
        method: payment.method,
        description: `Pedido ${payment.orderId}`,
        simulate: payment.metadata?.simulate,
        metadata: { orderId: payment.orderId },
      });
      await this.recordAttempt(payment.id, attempt, result.call, null);
      this.gatewayHealth.markUp(result.call.durationMs);

      const to = STATUS_FROM_GATEWAY[result.status] ?? PaymentStatus.PENDING;
      await this.safeTransition(
        processing,
        to,
        {
          source: PaymentEventSource.WORKER,
          reason: 'gateway_response',
          payload: { gatewayStatus: result.status },
        },
        {
          gatewayPaymentId: result.gatewayPaymentId,
          gatewayStatus: result.status,
          pixCode: result.pixCode,
          processedAt: new Date(),
          ...(to === PaymentStatus.FAILED && {
            failureCode: 'GATEWAY_FAILED',
            failureMessage: 'Gateway retornou failed',
          }),
        },
      );
    } catch (err) {
      if (!(err instanceof GatewayError)) throw err;
      await this.recordAttempt(payment.id, attempt, err.call, err.code);
      // gateway respondeu (mesmo recusando): esta no ar
      if (err.kind === 'rejected') this.gatewayHealth.markUp(err.call.durationMs);
      await this.handleGatewayError(processing, attempt, err);
    }
  }

  private async handleGatewayError(payment: Payment, attempt: number, err: GatewayError): Promise<void> {
    if (err.retryable && attempt < Config.gateway.maxAttempts) {
      const delayMs = retryDelayMs(attempt);
      const back = await this.safeTransition(payment, PaymentStatus.CREATED, {
        source: PaymentEventSource.WORKER,
        reason: 'gateway_retry_scheduled',
        payload: { code: err.code, httpStatus: err.call.httpStatus, delayMs },
      });
      if (back) {
        await this.queue.publish<IProcessPaymentMessage>(
          Queues.PAYMENT_PROCESS,
          { paymentId: payment.id },
          { attempt: attempt + 1, delayMs },
        );
      }
      return;
    }

    // dados recusados pelo gateway (400/422...): falha definitiva, repetir nao adianta
    if (err.kind === 'rejected') {
      await this.safeTransition(
        payment,
        PaymentStatus.FAILED,
        {
          source: PaymentEventSource.WORKER,
          reason: 'GATEWAY_REJECTED',
          payload: { code: err.code, httpStatus: err.call.httpStatus },
        },
        {
          failureCode: 'GATEWAY_REJECTED',
          failureMessage: `${err.code} (HTTP ${err.call.httpStatus ?? 'n/a'})`,
          processedAt: new Date(),
        },
      );
      return;
    }

    // gateway fora do ar (401/503 ou tentativas esgotadas): abre o circuito e estaciona o pagamento.
    // O job de recuperacao republica quando o health check do gateway voltar a ficar ok.
    this.gatewayHealth.markDown(err.code, err.call.httpStatus);
    Logger.error('gateway_unavailable_alert', {
      paymentId: payment.id,
      code: err.code,
      httpStatus: err.call.httpStatus,
      kind: err.kind,
    });
    await this.safeTransition(
      payment,
      PaymentStatus.CREATED,
      {
        source: PaymentEventSource.WORKER,
        reason: 'parked_gateway_unavailable',
        payload: { code: err.code, httpStatus: err.call.httpStatus, attempts: attempt },
      },
      {
        failureCode: PARKED_FAILURE_CODE,
        failureMessage: `${err.code} (HTTP ${err.call.httpStatus ?? 'n/a'})`,
        attempts: 0, // novo ciclo de tentativas apos a recuperacao (historico completo em gateway_attempts)
      },
    );
  }

  private recordAttempt(
    paymentId: string,
    attempt: number,
    call: IGatewayCallInfo,
    errorCode: string | null,
  ) {
    return this.paymentRepository.addAttempt({
      paymentId,
      operation: GatewayOperation.CREATE,
      attempt,
      errorCode,
      ...call,
    });
  }

  // conflitos de concorrencia (ex.: cancelado pelo cliente durante o processamento) nao sao erros do worker
  private async safeTransition(
    ...args: Parameters<PaymentTransitionService['execute']>
  ): Promise<Payment | null> {
    try {
      return await this.transition.execute(...args);
    } catch (err) {
      if (err instanceof AppError) {
        Logger.warn('payment_transition_skipped', {
          paymentId: args[0].id,
          to: args[1],
          code: err.errors[0]?.code,
        });
        return null;
      }
      throw err;
    }
  }
}

export default ProcessPaymentService;
