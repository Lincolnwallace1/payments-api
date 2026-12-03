export enum PaymentStatus {
  CREATED = 'created',
  PROCESSING = 'processing',
  PENDING = 'pending',
  APPROVED = 'approved',
  DECLINED = 'declined',
  FAILED = 'failed',
  CANCELLED = 'cancelled',
  EXPIRED = 'expired',
  REFUNDED = 'refunded',
}

export enum PaymentMethod {
  PIX = 'pix',
}

export enum PaymentEventSource {
  API = 'api',
  WORKER = 'worker',
  WEBHOOK = 'webhook',
  ADMIN = 'admin',
  SWEEPER = 'sweeper',
}

export enum GatewayOperation {
  CREATE = 'create',
  CANCEL = 'cancel',
  REFUND = 'refund',
}

// pagamento "estacionado": status `created` com este failure_code aguarda o gateway voltar
// (o job de recuperacao republica quando o health check do gateway volta a ficar ok)
export const PARKED_FAILURE_CODE = 'GATEWAY_UNAVAILABLE';

// estados que ocupam o pedido: no maximo um pagamento nesses estados por pedido
export const ACTIVE_PAYMENT_STATUSES = [
  PaymentStatus.CREATED,
  PaymentStatus.PROCESSING,
  PaymentStatus.PENDING,
  PaymentStatus.APPROVED,
];
