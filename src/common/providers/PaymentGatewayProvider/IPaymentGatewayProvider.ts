import { JsonObject } from '@common/infra/typeorm/JsonObject';
export type GatewayPaymentStatus =
  | 'pending'
  | 'approved'
  | 'declined'
  | 'failed'
  | 'cancelled'
  | 'refunded'
  | 'expired'
  | 'captured'
  | 'confirmed';

export type GatewaySimulation = 'pending' | 'approved' | 'declined' | 'failed';

export interface ICreateGatewayPaymentInput {
  reference: string; // nosso payment.id: permite reconciliar no gateway
  amountCents: number;
  currency: string;
  method: 'pix';
  description?: string;
  simulate?: GatewaySimulation; // o sandbox usa o campo status do body para simular o resultado
  metadata?: JsonObject;
}

// dados de cada chamada, persistidos em gateway_attempts
export interface IGatewayCallInfo {
  httpStatus: number | null;
  durationMs: number;
  requestBody: JsonObject | null;
  responseBody: JsonObject | null;
}

export interface IGatewayPayment {
  gatewayPaymentId: string;
  status: GatewayPaymentStatus;
  pixCode: string | null;
  call: IGatewayCallInfo;
}

export interface IGatewayHealth {
  healthy: boolean;
  latencyMs: number;
  httpStatus: number | null;
  error: string | null;
  checkedAt: Date;
}

export interface IPaymentGatewayProvider {
  readonly name: string;
  healthCheck(): Promise<IGatewayHealth>;
  createPayment(input: ICreateGatewayPaymentInput): Promise<IGatewayPayment>;
  cancelPayment(gatewayPaymentId: string): Promise<IGatewayPayment>;
  refundPayment(gatewayPaymentId: string): Promise<IGatewayPayment>;
  expirePayment(gatewayPaymentId: string): Promise<IGatewayPayment>;
}
