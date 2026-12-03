import { inject, injectable } from 'inversify';
import Config from '@config/index';
import Types from '@common/container/types';
import Logger from '@common/logs';
import { IGatewayHealth, IPaymentGatewayProvider } from './IPaymentGatewayProvider';

/**
 * Estado de saude do gateway com cache (evita gastar o rate limit de 120 req/min com sondas).
 * Funciona como circuit breaker simples para o worker:
 *  - markDown(): aberto apos falhas de indisponibilidade -> worker estaciona pagamentos sem chamar o gateway
 *  - a proxima sonda bem-sucedida (job de recuperacao ou /health) fecha o circuito
 */
@injectable()
class GatewayHealthService {
  private last: IGatewayHealth | null = null;
  private inflight: Promise<IGatewayHealth> | null = null;

  constructor(@inject(Types.PaymentGatewayProvider) private readonly gateway: IPaymentGatewayProvider) {}

  async check({ fresh = false }: { fresh?: boolean } = {}): Promise<IGatewayHealth> {
    const age = this.last ? Date.now() - this.last.checkedAt.getTime() : Infinity;
    if (!fresh && this.last && age < Config.gateway.healthTtlMs) return this.last;

    // requisicoes simultaneas compartilham a mesma sonda
    this.inflight ??= this.gateway.healthCheck().finally(() => {
      this.inflight = null;
    });
    this.update(await this.inflight);
    return this.last!;
  }

  // circuito aberto: ultima informacao conhecida e de indisponibilidade
  isDown(): boolean {
    return this.last !== null && !this.last.healthy;
  }

  markDown(error: string, httpStatus: number | null): void {
    this.update({ healthy: false, latencyMs: 0, httpStatus, error, checkedAt: new Date() });
  }

  markUp(latencyMs: number): void {
    if (this.last?.healthy) return;
    this.update({ healthy: true, latencyMs, httpStatus: 200, error: null, checkedAt: new Date() });
  }

  private update(health: IGatewayHealth): void {
    // loga apenas mudancas de estado (inclusive a primeira queda detectada)
    const changed = this.last ? this.last.healthy !== health.healthy : !health.healthy;
    if (changed) {
      Logger[health.healthy ? 'info' : 'error'](health.healthy ? 'gateway_up' : 'gateway_down', {
        provider: this.gateway.name,
        error: health.error,
        httpStatus: health.httpStatus,
      });
    }
    this.last = health;
  }
}

export default GatewayHealthService;
