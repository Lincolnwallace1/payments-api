import { z } from 'zod';
import { inject, injectable } from 'inversify';
import Types from '@common/container/types';
import { BuildPagination, IPaginated } from '@common/infra/http/helpers/Pagination';
import { IPaymentRepository } from '@modules/payment/repositories/IPaymentRepository';
import Payment from '@modules/payment/infra/typeorm/entities/Payment';
import { UserRole } from '@modules/user/infra/typeorm/entities/User';
import { ListPaymentsSchema } from './ListPaymentsSchema';

interface IRequest {
  auth: { userId: string; role: UserRole };
  query: z.infer<typeof ListPaymentsSchema>;
}

@injectable()
class ListPaymentsService {
  constructor(@inject(Types.PaymentRepository) private readonly paymentRepository: IPaymentRepository) {}

  public async execute({ auth, query }: IRequest): Promise<IPaginated<Payment>> {
    const userId = auth.role === UserRole.ADMIN ? undefined : auth.userId;
    const [records, total] = await this.paymentRepository.list({ ...query, userId });
    return BuildPagination(records, total, query);
  }
}

export default ListPaymentsService;
