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

type ActionOperation = GatewayOperation.CANCEL | GatewayOperation.REFUND | GatewayOperation.EXPIRE;

/**
 * Executa uma acao sincrona no gateway (cancel/refund/expire), registrando cada tentativa em
 * gateway_attempts. Falhas viram AppError 502. O registro permite ao sweeper confirmar acoes cuja
 * gravacao local falhou (reserva presa em cancelling/refunding).
 */
@injectable()
class GatewayActionService {
  constructor(
    @inject(Types.PaymentRepository) private readonly paymentRepository: IPaymentRepository,
    @inject(Types.PaymentGatewayProvider) private readonly gateway: IPaymentGatewayProvider,
  ) {}

  public async execute(payment: Payment, operation: ActionOperation): Promise<IGatewayPayment> {
    const gatewayId = payment.gatewayPaymentId!;
    const attempt = (await this.paymentRepository.countAttempts(payment.id, operation)) + 1;

    let result: IGatewayPayment;
    try {
      if (operation === GatewayOperation.CANCEL) result = await this.gateway.cancelPayment(gatewayId);
      else if (operation === GatewayOperation.REFUND) result = await this.gateway.refundPayment(gatewayId);
      else result = await this.gateway.expirePayment(gatewayId);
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
