import { GatewayPaymentStatus } from '@common/providers/PaymentGatewayProvider/IPaymentGatewayProvider';

// resultado de uma criacao no gateway, transportavel na fila
export interface IGatewayCreateResult {
  gatewayPaymentId: string;
  status: GatewayPaymentStatus;
  pixCode: string | null;
}

export interface IProcessPaymentMessage {
  paymentId: string;
  // presente quando o gateway ja respondeu mas a gravacao falhou: a resposta e aplicada sem cobrar de novo
  gatewayResult?: IGatewayCreateResult;
}
