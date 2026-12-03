import { inject, injectable } from 'inversify';
import Config from '@config/index';
import Types from '@common/container/types';
import Logger from '@common/logs';
import { IGatewayHealth, IPaymentGatewayProvider } from './IPaymentGatewayProvider';

export type CircuitState = 'closed' | 'open' | 'half_open';

/**
 * Saude do gateway + circuit breaker (estado em memoria, por processo).
 *
 *  closed    -> chamadas normais. Falhas consecutivas ENTRE pagamentos (>= threshold) ou 401/503 abrem o circuito.
 *  open      -> nenhuma chamada; pagamentos sao estacionados. Apos o cooldown passa a half_open.
 *  half_open -> uma unica chamada real de teste por vez: sucesso fecha, falha reabre.
 *
 * Um pagamento isolado que sempre falha nao abre o circuito: as falhas de outros pagamentos
 * bem-sucedidos zeram o contador. A sonda de saude (GET) e cacheada para nao gastar o rate limit.
 */
@injectable()
class GatewayHealthService {
  private last: IGatewayHealth | null = null;
  private inflight: Promise<IGatewayHealth> | null = null;
  private state: CircuitState = 'closed';
  private consecutiveFailures = 0;
  private openedAt = 0;
  private trialInFlight = false;

  constructor(@inject(Types.PaymentGatewayProvider) private readonly gateway: IPaymentGatewayProvider) {}

  get name(): string {
    return this.gateway.name;
  }

  circuit(): { state: CircuitState; consecutiveFailures: number } {
    this.maybeHalfOpen();
    return { state: this.state, consecutiveFailures: this.consecutiveFailures };
  }

  /** o worker pergunta antes de cada chamada; em half_open libera uma chamada de teste por vez */
  allowRequest(): boolean {
    this.maybeHalfOpen();
    if (this.state === 'closed') return true;
    if (this.state === 'half_open' && !this.trialInFlight) {
      this.trialInFlight = true;
      return true;
    }
    return false;
  }

  isOpen(): boolean {
    this.maybeHalfOpen();
    return this.state === 'open';
  }

  recordSuccess(latencyMs: number): void {
    this.consecutiveFailures = 0;
    this.trialInFlight = false;
    if (this.state !== 'closed') this.transitionTo('closed', null);
    this.last = { healthy: true, latencyMs, httpStatus: 200, error: null, checkedAt: new Date() };
  }

  /** `immediate`: falha de credencial/indisponibilidade declarada (401/503) abre o circuito na hora */
  recordFailure(error: string, httpStatus: number | null, { immediate = false } = {}): void {
    this.consecutiveFailures += 1;
    this.trialInFlight = false;
    this.last = { healthy: false, latencyMs: 0, httpStatus, error, checkedAt: new Date() };
    const shouldOpen =
      immediate ||
      this.state === 'half_open' ||
      this.consecutiveFailures >= Config.gateway.circuitFailureThreshold;
    if (shouldOpen && this.state !== 'open') this.transitionTo('open', error);
    if (shouldOpen) this.openedAt = Date.now();
  }

  /** libera a vaga de teste do half_open quando a chamada nao chegou a acontecer */
  releaseTrial(): void {
    this.trialInFlight = false;
  }

  /** sonda de saude (GET autenticado), com cache; sucesso com o circuito aberto vai para half_open */
  async check({ fresh = false }: { fresh?: boolean } = {}): Promise<IGatewayHealth> {
    const age = this.last ? Date.now() - this.last.checkedAt.getTime() : Infinity;
    if (!fresh && this.last && age < Config.gateway.healthTtlMs) return this.last;

    this.inflight ??= this.gateway.healthCheck().finally(() => {
      this.inflight = null;
    });
    const health = await this.inflight;
    this.last = health;
    if (health.healthy && this.state === 'open') this.transitionTo('half_open', null);
    return health;
  }

  private maybeHalfOpen(): void {
    if (this.state === 'open' && Date.now() - this.openedAt >= Config.gateway.circuitCooldownMs) {
      this.transitionTo('half_open', null);
    }
  }

  private transitionTo(state: CircuitState, error: string | null): void {
    const from = this.state;
    this.state = state;
    if (state === 'open') this.openedAt = Date.now();
    if (state !== 'half_open') this.trialInFlight = false;
    const log = state === 'open' ? Logger.error : Logger.info;
    log('gateway_circuit', { provider: this.gateway.name, from, to: state, error });
  }
}

export default GatewayHealthService;
