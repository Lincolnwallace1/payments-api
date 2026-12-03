import { inject, injectable } from 'inversify';
import Config from '@config/index';
import Types from '@common/container/types';
import Logger from '@common/logs';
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
  AWAITING_GATEWAY_RESULT,
  GatewayOperation,
  PaymentEventSource,
  PaymentStatus,
} from '@modules/payment/domain/PaymentStatus';
import { IGatewayCreateResult, IProcessPaymentMessage } from '@modules/payment/domain/PaymentMessages';
import Payment from '@modules/payment/infra/typeorm/entities/Payment';

// status devolvido pelo gateway na criacao -> nosso status
const STATUS_FROM_GATEWAY: Partial<Record<GatewayPaymentStatus, PaymentStatus>> = {
  pending: PaymentStatus.PENDING,
  approved: PaymentStatus.APPROVED,
  declined: PaymentStatus.DECLINED,
  failed: PaymentStatus.FAILED,
};

const rateLimiter = new TokenBucket(Config.gateway.rateLimitPerMin);
const RECONCILE_ATTEMPTS = 3;

export const retryDelayMs = (retry: number): number =>
  Math.min(Config.gateway.retryBaseDelayMs * 2 ** (retry - 1), 5 * 60_000);

/**
 * Envia o pagamento ao gateway (worker). Garantias:
 *  - consumidor idempotente: so processa `created`/`retrying`, e a passagem para `processing` e condicional;
 *  - nunca cobra de novo um pagamento que ja tem uma criacao bem-sucedida registrada;
 *  - nunca descarta uma resposta de sucesso: em conflito, recarrega e reconcilia; se a gravacao falhar,
 *    republica a mensagem com o resultado embutido.
 */
@injectable()
class ProcessPaymentService {
  constructor(
    @inject(Types.PaymentRepository) private readonly paymentRepository: IPaymentRepository,
    @inject(Types.PaymentGatewayProvider) private readonly gateway: IPaymentGatewayProvider,
    @inject(Types.QueueProvider) private readonly queue: IQueueProvider,
    @inject(PaymentTransitionService) private readonly transition: PaymentTransitionService,
    @inject(GatewayHealthService) private readonly circuit: GatewayHealthService,
  ) {}

  public async execute({ paymentId, gatewayResult }: IProcessPaymentMessage): Promise<void> {
    const payment = await this.paymentRepository.findById(paymentId);
    if (!payment) {
      Logger.warn('payment_process_not_found', { paymentId });
      return;
    }

    // resposta ja obtida em uma execucao anterior cuja gravacao falhou
    if (gatewayResult) {
      await this.applyCreateResult(payment, gatewayResult);
      return;
    }

    if (payment.status !== PaymentStatus.CREATED && payment.status !== PaymentStatus.RETRYING) {
      Logger.info('payment_process_skipped', { paymentId, status: payment.status });
      return;
    }

    // o gateway ja cobrou numa tentativa anterior (ex.: o banco caiu depois da resposta): reaplica
    const previous = await this.paymentRepository.findSuccessfulAttempt(paymentId, GatewayOperation.CREATE);
    if (previous?.responseBody?.id) {
      Logger.warn('payment_previous_charge_reapplied', {
        paymentId,
        gatewayPaymentId: previous.responseBody.id,
      });
      await this.applyCreateResult(payment, {
        gatewayPaymentId: previous.responseBody.id,
        status: previous.responseBody.status,
        pixCode: previous.responseBody.pix_code ?? null,
      });
      return;
    }

    if (payment.attempts >= Config.gateway.maxTotalAttempts) {
      await this.transition.tryExecute(
        payment,
        PaymentStatus.FAILED,
        { source: PaymentEventSource.WORKER, reason: 'GATEWAY_ATTEMPTS_LIMIT' },
        {
          failureCode: 'GATEWAY_ATTEMPTS_LIMIT',
          failureMessage: 'Limite total de envios ao gateway atingido',
          processedAt: new Date(),
        },
      );
      return;
    }

    // circuito aberto: estaciona sem chamar o gateway nem gastar tentativa
    if (!this.circuit.allowRequest()) {
      await this.park(payment, 'circuit_open', null, null);
      return;
    }

    // espera o rate limit ANTES de assumir o pagamento: `processing` dura so a chamada ao gateway
    await rateLimiter.acquire();

    const attempt = payment.attempts + 1;
    const processing = await this.transition.tryExecute(
      payment,
      PaymentStatus.PROCESSING,
      { source: PaymentEventSource.WORKER, reason: `attempt_${attempt}` },
      { attempts: attempt },
    );
    if (!processing) {
      this.circuit.releaseTrial();
      return;
    }

    let result;
    try {
      result = await this.gateway.createPayment({
        reference: payment.id,
        amountCents: payment.amountCents,
        currency: payment.currency,
        method: payment.method,
        description: `Pedido ${payment.orderId}`,
        simulate: payment.metadata?.simulate,
        metadata: { orderId: payment.orderId },
      });
    } catch (err) {
      if (!(err instanceof GatewayError)) throw err;
      await this.recordAttempt(payment.id, attempt, err.call, err.code);
      await this.handleGatewayError(processing, err);
      return;
    }

    this.circuit.recordSuccess(result.call.durationMs);
    const created: IGatewayCreateResult = {
      gatewayPaymentId: result.gatewayPaymentId,
      status: result.status,
      pixCode: result.pixCode,
    };
    try {
      await this.recordAttempt(payment.id, attempt, result.call, null);
      await this.applyCreateResult(processing, created);
    } catch (err) {
      // o gateway cobrou mas nao conseguimos gravar: a resposta viaja na fila e e aplicada depois
      Logger.error('payment_result_persist_failed', { paymentId, error: (err as Error).message });
      await this.queue.publish<IProcessPaymentMessage>(
        Queues.PAYMENT_PROCESS,
        { paymentId, gatewayResult: created },
        { delayMs: Config.gateway.retryBaseDelayMs },
      );
    }
  }

  /**
   * Aplica a resposta de criacao do gateway. Em conflito de versao (outro processo mexeu no pagamento)
   * recarrega e tenta de novo: a resposta de uma cobranca nunca e descartada.
   */
  async applyCreateResult(payment: Payment, result: IGatewayCreateResult): Promise<void> {
    const to = STATUS_FROM_GATEWAY[result.status] ?? PaymentStatus.PENDING;
    const patch = {
      gatewayPaymentId: result.gatewayPaymentId,
      gatewayStatus: result.status,
      pixCode: result.pixCode,
      processedAt: new Date(),
      retryCount: 0,
      failureCode: to === PaymentStatus.FAILED ? 'GATEWAY_FAILED' : null,
      failureMessage: to === PaymentStatus.FAILED ? 'Gateway retornou failed' : null,
      ...(to === PaymentStatus.PENDING && {
        expiresAt: new Date(Date.now() + Config.payment.pixExpirationMinutes * 60_000),
      }),
    };

    let current: Payment | null = payment;
    for (let i = 0; i < RECONCILE_ATTEMPTS && current; i += 1) {
      if (!AWAITING_GATEWAY_RESULT.includes(current.status)) {
        if (current.gatewayPaymentId !== result.gatewayPaymentId) {
          // ex.: cancelado localmente enquanto o gateway cobrava -> exige acao (estorno/cancelamento manual)
          Logger.error('payment_charged_after_final_state', {
            paymentId: current.id,
            status: current.status,
            gatewayPaymentId: result.gatewayPaymentId,
            gatewayStatus: result.status,
          });
        }
        return;
      }
      const updated = await this.transition.tryExecute(
        current,
        to,
        {
          source: PaymentEventSource.WORKER,
          reason: 'gateway_response',
          payload: { gatewayStatus: result.status, gatewayPaymentId: result.gatewayPaymentId },
        },
        patch,
      );
      if (updated) return;
      current = await this.paymentRepository.findById(payment.id);
    }
    throw new Error(`nao foi possivel aplicar a resposta do gateway ao pagamento ${payment.id}`);
  }

  private async handleGatewayError(payment: Payment, err: GatewayError): Promise<void> {
    const failure = { code: err.code, httpStatus: err.call.httpStatus };

    // dados recusados (400/422...): o gateway esta no ar; repetir nao adianta
    if (err.kind === 'rejected') {
      this.circuit.recordSuccess(err.call.durationMs);
      await this.transition.tryExecute(
        payment,
        PaymentStatus.FAILED,
        { source: PaymentEventSource.WORKER, reason: 'GATEWAY_REJECTED', payload: failure },
        {
          failureCode: 'GATEWAY_REJECTED',
          failureMessage: `${err.code} (HTTP ${err.call.httpStatus ?? 'n/a'})`,
          processedAt: new Date(),
        },
      );
      return;
    }

    // credencial/indisponibilidade declarada (401/503): abre o circuito na hora
    this.circuit.recordFailure(err.code, err.call.httpStatus, { immediate: err.kind === 'unavailable' });
    if (this.circuit.isOpen()) {
      await this.park(payment, 'gateway_unavailable', err.code, err.call.httpStatus);
      return;
    }

    // falha transitoria de um pagamento com o gateway no ar: retry com backoff, depois failed
    const retry = payment.retryCount + 1;
    if (retry >= Config.gateway.maxAttempts) {
      await this.transition.tryExecute(
        payment,
        PaymentStatus.FAILED,
        { source: PaymentEventSource.WORKER, reason: 'GATEWAY_RETRIES_EXHAUSTED', payload: failure },
        {
          failureCode: 'GATEWAY_RETRIES_EXHAUSTED',
          failureMessage: `${err.code} (HTTP ${err.call.httpStatus ?? 'n/a'})`,
          processedAt: new Date(),
        },
      );
      return;
    }
    const delayMs = retryDelayMs(retry);
    const retrying = await this.transition.tryExecute(
      payment,
      PaymentStatus.RETRYING,
      {
        source: PaymentEventSource.WORKER,
        reason: 'gateway_retry_scheduled',
        payload: { ...failure, delayMs },
      },
      { retryCount: retry, failureCode: err.code, failureMessage: `HTTP ${err.call.httpStatus ?? 'n/a'}` },
    );
    // se a publicacao falhar, o sweeper republica pagamentos parados em `retrying`
    if (retrying) {
      await this.queue.publish<IProcessPaymentMessage>(
        Queues.PAYMENT_PROCESS,
        { paymentId: payment.id },
        { delayMs },
      );
    }
  }

  private async park(payment: Payment, reason: string, code: string | null, httpStatus: number | null) {
    Logger.warn('payment_parked', { paymentId: payment.id, reason, code });
    await this.transition.tryExecute(
      payment,
      PaymentStatus.PARKED,
      { source: PaymentEventSource.WORKER, reason: `parked_${reason}`, payload: { code, httpStatus } },
      {
        failureCode: 'GATEWAY_UNAVAILABLE',
        failureMessage: code ? `${code} (HTTP ${httpStatus ?? 'n/a'})` : 'Gateway indisponivel',
        retryCount: 0,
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
}

export default ProcessPaymentService;
