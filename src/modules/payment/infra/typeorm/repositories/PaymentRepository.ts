import { inject, injectable } from 'inversify';
import { Between, EntityManager, In, LessThanOrEqual, MoreThanOrEqual } from 'typeorm';
import Types from '@common/container/types';
import { IDatabaseProvider } from '@common/providers/DatabaseProvider/IDatabaseProvider';
import {
  ICreatePaymentDTO,
  IGatewayAttemptDTO,
  IListPaymentsFilter,
  IPaymentEventDTO,
  IPaymentPatch,
  IPaymentRepository,
} from '@modules/payment/repositories/IPaymentRepository';
import { PaymentStatus } from '@modules/payment/domain/PaymentStatus';
import Payment from '../entities/Payment';
import PaymentEvent from '../entities/PaymentEvent';
import GatewayAttempt from '../entities/GatewayAttempt';

@injectable()
class PaymentRepository implements IPaymentRepository {
  constructor(@inject(Types.DatabaseProvider) private readonly db: IDatabaseProvider) {}

  private repo(manager?: EntityManager) {
    return this.db.getRepository(Payment, manager);
  }

  async create(data: ICreatePaymentDTO, event: IPaymentEventDTO, manager?: EntityManager): Promise<Payment> {
    const payment = await this.repo(manager).save(this.repo(manager).create(data));
    await this.db.getRepository(PaymentEvent, manager).insert({
      paymentId: payment.id,
      fromStatus: null,
      toStatus: payment.status,
      source: event.source,
      reason: event.reason ?? null,
      payload: event.payload ?? null,
    });
    return payment;
  }

  findById(id: string, manager?: EntityManager): Promise<Payment | null> {
    return this.repo(manager).findOne({ where: { id } });
  }

  findByGatewayId(gatewayPaymentId: string): Promise<Payment | null> {
    return this.repo().findOne({ where: { gatewayPaymentId } });
  }

  findByIdempotencyKey(userId: string, idempotencyKey: string): Promise<Payment | null> {
    return this.repo().findOne({ where: { userId, idempotencyKey } });
  }

  list({
    offset,
    limit,
    userId,
    status,
    method,
    orderId,
    from,
    to,
  }: IListPaymentsFilter): Promise<[Payment[], number]> {
    let createdAt;
    if (from && to) createdAt = Between(from, to);
    else if (from) createdAt = MoreThanOrEqual(from);
    else if (to) createdAt = LessThanOrEqual(to);

    return this.repo().findAndCount({
      where: {
        ...(userId && { userId }),
        ...(status?.length && { status: In(status) }),
        ...(method && { method }),
        ...(orderId && { orderId }),
        ...(createdAt && { createdAt }),
      },
      order: { createdAt: 'DESC' },
      skip: offset,
      take: limit,
    });
  }

  listEvents(paymentId: string): Promise<PaymentEvent[]> {
    return this.db.getRepository(PaymentEvent).find({ where: { paymentId }, order: { id: 'ASC' } });
  }

  listAttempts(paymentId: string): Promise<GatewayAttempt[]> {
    return this.db.getRepository(GatewayAttempt).find({ where: { paymentId }, order: { id: 'ASC' } });
  }

  async transition(
    payment: Payment,
    to: PaymentStatus,
    event: IPaymentEventDTO,
    patch: IPaymentPatch,
    manager: EntityManager,
  ): Promise<Payment | null> {
    const result = await this.repo(manager)
      .createQueryBuilder()
      .update(Payment)
      .set({ ...patch, status: to, version: () => 'version + 1' })
      .where('id = :id AND status = :from AND version = :version', {
        id: payment.id,
        from: payment.status,
        version: payment.version,
      })
      .execute();

    if (!result.affected) return null;

    await this.db.getRepository(PaymentEvent, manager).insert({
      paymentId: payment.id,
      fromStatus: payment.status,
      toStatus: to,
      source: event.source,
      reason: event.reason ?? null,
      payload: event.payload ?? null,
    });

    return Object.assign(new Payment(), payment, patch, {
      status: to,
      version: payment.version + 1,
      updatedAt: new Date(),
    });
  }

  async update(id: string, patch: IPaymentPatch): Promise<void> {
    await this.repo().update({ id }, patch);
  }

  async addAttempt(data: IGatewayAttemptDTO): Promise<void> {
    await this.db.getRepository(GatewayAttempt).insert(data);
  }

  findStuck(statuses: PaymentStatus[], olderThan: Date, limit: number): Promise<Payment[]> {
    return this.repo()
      .createQueryBuilder('p')
      .where('p.status IN (:...statuses)', { statuses })
      .andWhere('p.updatedAt < :olderThan', { olderThan })
      .andWhere(`NOT (p.status = 'created' AND p.failureCode IS NOT NULL)`)
      .orderBy('p.updatedAt', 'ASC')
      .take(limit)
      .getMany();
  }

  findParked(limit: number): Promise<Payment[]> {
    return this.repo()
      .createQueryBuilder('p')
      .where(`p.status = 'created' AND p.failureCode IS NOT NULL`)
      .orderBy('p.updatedAt', 'ASC')
      .take(limit)
      .getMany();
  }
}

export default PaymentRepository;
