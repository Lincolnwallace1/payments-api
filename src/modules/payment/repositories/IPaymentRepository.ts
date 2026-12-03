import { JsonObject } from '@common/infra/typeorm/JsonObject';
import { EntityManager } from 'typeorm';
import Payment from '@modules/payment/infra/typeorm/entities/Payment';
import PaymentEvent from '@modules/payment/infra/typeorm/entities/PaymentEvent';
import GatewayAttempt from '@modules/payment/infra/typeorm/entities/GatewayAttempt';
import { IPagination } from '@common/infra/http/helpers/Pagination';
import {
  GatewayOperation,
  PaymentEventSource,
  PaymentMethod,
  PaymentStatus,
} from '@modules/payment/domain/PaymentStatus';

export interface ICreatePaymentDTO {
  orderId: string;
  userId: string;
  amountCents: number;
  currency: string;
  method: PaymentMethod;
  idempotencyKey: string;
  requestHash: string;
  metadata: JsonObject;
}

export interface IListPaymentsFilter extends IPagination {
  userId?: string;
  status?: PaymentStatus[];
  method?: PaymentMethod;
  orderId?: string;
  from?: Date;
  to?: Date;
}

export type IPaymentPatch = Partial<
  Pick<
    Payment,
    | 'gatewayPaymentId'
    | 'gatewayStatus'
    | 'pixCode'
    | 'failureCode'
    | 'failureMessage'
    | 'attempts'
    | 'retryCount'
    | 'expiresAt'
    | 'processedAt'
  >
>;

export interface IPaymentEventDTO {
  source: PaymentEventSource;
  reason?: string | null;
  payload?: JsonObject | null;
}

export interface IGatewayAttemptDTO {
  paymentId: string;
  operation: GatewayOperation;
  attempt: number;
  httpStatus: number | null;
  errorCode: string | null;
  durationMs: number;
  requestBody: JsonObject | null;
  responseBody: JsonObject | null;
}

export interface IPaymentStatusStats {
  status: PaymentStatus;
  count: number;
  oldestUpdatedAt: Date | null;
}

/**
 * Nao existe escrita "solta" no pagamento: toda mudanca passa por `transition`,
 * condicionada ao status e a versao lidos (lock otimista).
 */
export interface IPaymentRepository {
  create(data: ICreatePaymentDTO, event: IPaymentEventDTO, manager?: EntityManager): Promise<Payment>;
  findById(id: string, manager?: EntityManager): Promise<Payment | null>;
  findByGatewayId(gatewayPaymentId: string, manager?: EntityManager): Promise<Payment | null>;
  findByIdempotencyKey(
    userId: string,
    idempotencyKey: string,
    manager?: EntityManager,
  ): Promise<Payment | null>;
  list(filter: IListPaymentsFilter): Promise<[Payment[], number]>;
  listEvents(paymentId: string): Promise<PaymentEvent[]>;
  listAttempts(paymentId: string): Promise<GatewayAttempt[]>;
  /**
   * Transicao atomica com lock otimista: so aplica se o pagamento ainda estiver no status e na
   * versao lidos. Grava o payment_event na mesma transacao. Retorna null se outro processo
   * alterou o pagamento antes.
   */
  transition(
    payment: Payment,
    to: PaymentStatus,
    event: IPaymentEventDTO,
    patch: IPaymentPatch,
    manager: EntityManager,
  ): Promise<Payment | null>;
  addAttempt(data: IGatewayAttemptDTO): Promise<void>;
  countAttempts(paymentId: string, operation: GatewayOperation): Promise<number>;
  // ultima chamada bem-sucedida ao gateway: permite reaplicar um resultado em vez de cobrar de novo
  findSuccessfulAttempt(paymentId: string, operation: GatewayOperation): Promise<GatewayAttempt | null>;
  countSuccessfulAttemptsSince(operation: GatewayOperation, since: Date): Promise<number>;
  findByStatusOlderThan(statuses: PaymentStatus[], olderThan: Date, limit: number): Promise<Payment[]>;
  findExpiredPending(now: Date, limit: number): Promise<Payment[]>;
  statsByStatus(): Promise<IPaymentStatusStats[]>;
}
