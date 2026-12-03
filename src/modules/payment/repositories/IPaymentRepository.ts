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

export interface IPaymentRepository {
  create(data: ICreatePaymentDTO, event: IPaymentEventDTO, manager?: EntityManager): Promise<Payment>;
  findById(id: string, manager?: EntityManager): Promise<Payment | null>;
  findByGatewayId(gatewayPaymentId: string): Promise<Payment | null>;
  findByIdempotencyKey(userId: string, idempotencyKey: string): Promise<Payment | null>;
  list(filter: IListPaymentsFilter): Promise<[Payment[], number]>;
  listEvents(paymentId: string): Promise<PaymentEvent[]>;
  listAttempts(paymentId: string): Promise<GatewayAttempt[]>;
  /**
   * Transicao atomica com lock otimista: so aplica se o pagamento ainda estiver em `from`
   * com a mesma `version`. Grava o payment_event na mesma transacao.
   * Retorna null se outro processo alterou o pagamento antes.
   */
  transition(
    payment: Payment,
    to: PaymentStatus,
    event: IPaymentEventDTO,
    patch: IPaymentPatch,
    manager: EntityManager,
  ): Promise<Payment | null>;
  update(id: string, patch: IPaymentPatch): Promise<void>;
  addAttempt(data: IGatewayAttemptDTO): Promise<void>;
  // pagamentos parados em created/processing (exclui os estacionados aguardando o gateway)
  findStuck(statuses: PaymentStatus[], olderThan: Date, limit: number): Promise<Payment[]>;
  findParked(limit: number): Promise<Payment[]>;
}
