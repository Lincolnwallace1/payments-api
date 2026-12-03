import axios, { AxiosInstance, isAxiosError } from 'axios';
import { injectable } from 'inversify';
import Config from '@config/index';
import Logger from '@common/logs';
import GatewayError from '../GatewayError';
import {
  GatewayPaymentStatus,
  ICreateGatewayPaymentInput,
  IGatewayHealth,
  IGatewayPayment,
  IPaymentGatewayProvider,
} from '../IPaymentGatewayProvider';

interface IJuntosPaymentResponse {
  id: string;
  status: GatewayPaymentStatus;
  pix_code?: string;
  [key: string]: unknown;
}

// adapter da API Juntos Se Faz (https://www.juntosefaz.com.br/gateway/docs)
@injectable()
class JuntosSeFazProvider implements IPaymentGatewayProvider {
  public readonly name = 'juntosefaz';
  private readonly http: AxiosInstance;

  constructor() {
    this.http = axios.create({
      baseURL: Config.gateway.url,
      timeout: Config.gateway.timeoutMs,
      headers: { Authorization: `Bearer ${Config.gateway.token}`, 'Content-Type': 'application/json' },
      // tratamos todos os status manualmente
      validateStatus: () => true,
    });
  }

  // o gateway nao expoe /health autenticado: uma listagem barata valida conectividade e credencial
  async healthCheck(): Promise<IGatewayHealth> {
    const start = performance.now();
    try {
      const res = await this.http.get('/payments', {
        params: { reference: 'healthcheck' },
        timeout: Config.gateway.healthTimeoutMs,
      });
      const healthy = res.status >= 200 && res.status < 300;
      return {
        healthy,
        latencyMs: Math.round(performance.now() - start),
        httpStatus: res.status,
        error: healthy ? null : ((res.data as { error?: string })?.error ?? `HTTP_${res.status}`),
        checkedAt: new Date(),
      };
    } catch (err) {
      return {
        healthy: false,
        latencyMs: Math.round(performance.now() - start),
        httpStatus: null,
        error: isAxiosError(err) ? (err.code ?? 'NETWORK_ERROR') : 'NETWORK_ERROR',
        checkedAt: new Date(),
      };
    }
  }

  createPayment(input: ICreateGatewayPaymentInput): Promise<IGatewayPayment> {
    return this.request('/payments', {
      // a API trabalha com valor decimal; internamente usamos centavos
      amount: input.amountCents / 100,
      currency: input.currency,
      reference: input.reference,
      method: input.method,
      description: input.description,
      metadata: input.metadata,
      ...(input.simulate && { status: input.simulate }),
    });
  }

  cancelPayment(gatewayPaymentId: string): Promise<IGatewayPayment> {
    return this.request(`/payments/${encodeURIComponent(gatewayPaymentId)}/cancel`, {});
  }

  refundPayment(gatewayPaymentId: string): Promise<IGatewayPayment> {
    return this.request(`/payments/${encodeURIComponent(gatewayPaymentId)}/refund`, {});
  }

  expirePayment(gatewayPaymentId: string): Promise<IGatewayPayment> {
    return this.request(`/payments/${encodeURIComponent(gatewayPaymentId)}/expire`, {});
  }

  private async request(path: string, body: Record<string, unknown>): Promise<IGatewayPayment> {
    const start = performance.now();
    let httpStatus: number;
    let responseBody: Record<string, unknown> | null;

    try {
      const response = await this.http.post<IJuntosPaymentResponse>(path, body);
      httpStatus = response.status;
      responseBody = typeof response.data === 'object' && response.data ? response.data : null;
    } catch (err) {
      // timeout / erro de rede: sem status HTTP
      const durationMs = Math.round(performance.now() - start);
      const code = isAxiosError(err) ? (err.code ?? 'NETWORK_ERROR') : 'NETWORK_ERROR';
      Logger.warn('gateway_network_error', { provider: this.name, path, code, durationMs });
      throw new GatewayError('retryable', code, {
        httpStatus: null,
        durationMs,
        requestBody: body,
        responseBody: null,
      });
    }

    const durationMs = Math.round(performance.now() - start);
    const call = { httpStatus, durationMs, requestBody: body, responseBody };

    if (httpStatus >= 200 && httpStatus < 300 && responseBody?.id) {
      Logger.info('gateway_call', { provider: this.name, path, httpStatus, durationMs });
      const data = responseBody as IJuntosPaymentResponse;
      return { gatewayPaymentId: data.id, status: data.status, pixCode: data.pix_code ?? null, call };
    }

    const code = (responseBody?.error as string | undefined) ?? `HTTP_${httpStatus}`;
    const kind = httpStatus >= 200 && httpStatus < 300 ? 'retryable' : GatewayError.classify(httpStatus);
    Logger.warn('gateway_call_failed', { provider: this.name, path, httpStatus, code, kind, durationMs });
    throw new GatewayError(kind, code, call);
  }
}

export default JuntosSeFazProvider;
