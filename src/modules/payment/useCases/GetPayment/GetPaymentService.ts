import { inject, injectable } from 'inversify';
import Types from '@common/container/types';
import { AppError, Errors } from '@common/errors';
import { IPaymentRepository } from '@modules/payment/repositories/IPaymentRepository';
import Payment from '@modules/payment/infra/typeorm/entities/Payment';
import PaymentEvent from '@modules/payment/infra/typeorm/entities/PaymentEvent';
import GatewayAttempt from '@modules/payment/infra/typeorm/entities/GatewayAttempt';
import { UserRole } from '@modules/user/infra/typeorm/entities/User';

interface IResponse {
  payment: Payment;
  events: PaymentEvent[];
  gatewayAttempts: GatewayAttempt[] | null; // somente admin
}

@injectable()
class GetPaymentService {
  constructor(@inject(Types.PaymentRepository) private readonly paymentRepository: IPaymentRepository) {}

  public async execute({
    id,
    auth,
  }: {
    id: string;
    auth: { userId: string; role: UserRole };
  }): Promise<IResponse> {
    const payment = await this.paymentRepository.findById(id);
    const isAdmin = auth.role === UserRole.ADMIN;
    if (!payment || (!isAdmin && payment.userId !== auth.userId))
      throw new AppError(Errors.PAYMENT_NOT_FOUND);

    const [events, gatewayAttempts] = await Promise.all([
      this.paymentRepository.listEvents(id),
      isAdmin ? this.paymentRepository.listAttempts(id) : Promise.resolve(null),
    ]);
    return { payment, events, gatewayAttempts };
  }
}

export default GetPaymentService;
