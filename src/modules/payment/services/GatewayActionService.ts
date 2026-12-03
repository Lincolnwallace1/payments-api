import { inject, injectable } from 'inversify';
import Types from '@common/container/types';
import { AppError, Errors } from '@common/errors';
import GatewayError from '@common/providers/PaymentGatewayProvider/GatewayError';
import {
  IGatewayPayment,
  IPaymentGatewayProvider,
} from '@common/providers/PaymentGatewayProvider/IPaymentGatewayProvider';
import { IPaymentRepository } from '@modules/payment/repositories/IPaymentRepository';
import { GatewayOperation } from '@modules/payment/domain/PaymentStatus';
import Payment from '@modules/payment/infra/typeorm/entities/Payment';

/**
 * Executa uma acao sincrona no gateway (cancel/refund), registrando a tentativa.
 * Falhas viram 502: o estado local so muda depois que o gateway confirma.
 */
@injectable()
class GatewayActionService {
  constructor(
    @inject(Types.PaymentRepository) private readonly paymentRepository: IPaymentRepository,
    @inject(Types.PaymentGatewayProvider) private readonly gateway: IPaymentGatewayProvider,
  ) {}

  public async execute(payment: Payment, operation: GatewayOperation.CANCEL | GatewayOperation.REFUND) {
    const gatewayId = payment.gatewayPaymentId!;
    const attempts = await this.paymentRepository.listAttempts(payment.id);
    const attempt = attempts.filter((a) => a.operation === operation).length + 1;

    let result: IGatewayPayment;
    try {
      result =
        operation === GatewayOperation.CANCEL
          ? await this.gateway.cancelPayment(gatewayId)
          : await this.gateway.refundPayment(gatewayId);
    } catch (err) {
      if (!(err instanceof GatewayError)) throw err;
      await this.paymentRepository.addAttempt({
        paymentId: payment.id,
        operation,
        attempt,
        errorCode: err.code,
        ...err.call,
      });
      const base = err.kind === 'rejected' ? Errors.GATEWAY_REJECTED : Errors.GATEWAY_UNAVAILABLE;
      throw new AppError({ ...base, detail: `${base.detail} (${err.code})` });
    }

    await this.paymentRepository.addAttempt({
      paymentId: payment.id,
      operation,
      attempt,
      errorCode: null,
      ...result.call,
    });
    return result;
  }
}

export default GatewayActionService;
