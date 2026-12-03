export enum PaymentStatus {
  CREATED = 'created', // novo: nunca foi enviado ao gateway
  PROCESSING = 'processing', // um worker esta chamando o gateway
  RETRYING = 'retrying', // ja foi enviado; resultado incerto ou falha transitoria, aguardando nova tentativa
  PARKED = 'parked', // gateway fora do ar: aguardando recuperacao
  PENDING = 'pending', // PIX gerado, aguardando pagamento
  APPROVED = 'approved',
  DECLINED = 'declined',
  FAILED = 'failed',
  CANCELLING = 'cancelling', // cancelamento reservado, chamada ao gateway em andamento
  CANCELLED = 'cancelled',
  EXPIRED = 'expired',
  REFUNDING = 'refunding', // estorno reservado, chamada ao gateway em andamento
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
  EXPIRE = 'expire',
}

// estados que ocupam o pedido: no maximo um pagamento nesses estados por pedido (indice unico parcial)
export const ACTIVE_PAYMENT_STATUSES = [
  PaymentStatus.CREATED,
  PaymentStatus.PROCESSING,
  PaymentStatus.RETRYING,
  PaymentStatus.PARKED,
  PaymentStatus.PENDING,
  PaymentStatus.CANCELLING,
  PaymentStatus.APPROVED,
  PaymentStatus.REFUNDING,
];

// estados em que uma resposta de criacao do gateway ainda pode ser aplicada
export const AWAITING_GATEWAY_RESULT = [
  PaymentStatus.PROCESSING,
  PaymentStatus.RETRYING,
  PaymentStatus.PARKED,
];
