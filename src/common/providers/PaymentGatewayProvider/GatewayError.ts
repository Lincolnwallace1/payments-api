import { IGatewayCallInfo } from './IPaymentGatewayProvider';

/**
 * retryable:     falha transitoria (429, 5xx, timeout, rede) -> tentar novamente com backoff
 * rejected:      o gateway recusou os dados (400, 404, 413, 422) -> nao adianta repetir
 * unavailable:   problema de credencial/configuracao (401, 403, 503) -> falha e alerta
 */
export type GatewayErrorKind = 'retryable' | 'rejected' | 'unavailable';

class GatewayError extends Error {
  constructor(
    public readonly kind: GatewayErrorKind,
    public readonly code: string,
    public readonly call: IGatewayCallInfo,
    message?: string,
  ) {
    super(message ?? `gateway_error:${code}`);
    this.name = 'GatewayError';
  }

  get retryable(): boolean {
    return this.kind === 'retryable';
  }

  static classify(httpStatus: number | null): GatewayErrorKind {
    if (httpStatus === null) return 'retryable';
    if (httpStatus === 429 || httpStatus >= 500) return httpStatus === 503 ? 'unavailable' : 'retryable';
    if (httpStatus === 401 || httpStatus === 403) return 'unavailable';
    return 'rejected';
  }
}

export default GatewayError;
