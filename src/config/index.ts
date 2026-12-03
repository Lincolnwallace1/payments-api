import ConfigSchema, { IConfig } from './ConfigSchema';

const env = process.env;

const parsed = ConfigSchema.safeParse({
  env: env.NODE_ENV,
  api: {
    port: env.API_PORT ?? env.PORT,
    host: env.API_HOST,
    corsOrigin: env.CORS_ORIGIN,
    trustProxy: env.TRUST_PROXY,
  },
  swagger: { enabled: env.SWAGGER_ENABLED },
  logs: { enabled: env.LOGS_ENABLED, level: env.LOGS_LEVEL },
  postgres: {
    host: env.POSTGRES_HOST,
    port: env.POSTGRES_PORT,
    user: env.POSTGRES_USER,
    password: env.POSTGRES_PASSWORD,
    database: env.POSTGRES_DATABASE,
    logging: env.POSTGRES_LOGGING,
    ssl: env.POSTGRES_SSL,
    sslRejectUnauthorized: env.POSTGRES_SSL_REJECT_UNAUTHORIZED,
    sslCa: env.POSTGRES_SSL_CA || undefined,
    poolMax: env.POSTGRES_POOL_MAX,
  },
  rabbitmq: { url: env.RABBITMQ_URL, prefetch: env.RABBITMQ_PREFETCH },
  auth: { jwtSecret: env.AUTH_JWT_SECRET, jwtExp: env.AUTH_JWT_EXP },
  seed: { adminEmail: env.SEED_ADMIN_EMAIL, adminPassword: env.SEED_ADMIN_PASSWORD || undefined },
  gateway: {
    url: env.JUNTOS_API_URL,
    token: env.JUNTOS_API_TOKEN,
    timeoutMs: env.JUNTOS_TIMEOUT_MS,
    rateLimitPerMin: env.GATEWAY_RATE_LIMIT_PER_MIN,
    maxAttempts: env.GATEWAY_MAX_ATTEMPTS,
    retryBaseDelayMs: env.GATEWAY_RETRY_BASE_DELAY_MS,
    healthTtlMs: env.GATEWAY_HEALTH_TTL_MS,
    healthTimeoutMs: env.GATEWAY_HEALTH_TIMEOUT_MS,
    recoveryIntervalMs: env.GATEWAY_RECOVERY_INTERVAL_MS,
    parkMaxAgeMs: env.GATEWAY_PARK_MAX_AGE_MS,
    maxTotalAttempts: env.GATEWAY_MAX_TOTAL_ATTEMPTS,
    circuitFailureThreshold: env.GATEWAY_CIRCUIT_FAILURE_THRESHOLD,
    circuitCooldownMs: env.GATEWAY_CIRCUIT_COOLDOWN_MS,
    halfOpenBatch: env.GATEWAY_HALF_OPEN_BATCH,
    simulationEnabled: env.GATEWAY_SIMULATION_ENABLED,
  },
  payment: {
    pixExpirationMinutes: env.PIX_EXPIRATION_MINUTES,
    expirationCheckIntervalMs: env.PIX_EXPIRATION_CHECK_INTERVAL_MS,
  },
  webhook: { secret: env.WEBHOOK_SECRET, toleranceSeconds: env.WEBHOOK_TOLERANCE_SECONDS },
  worker: {
    sweeperIntervalMs: env.SWEEPER_INTERVAL_MS,
    sweeperStuckAfterMs: env.SWEEPER_STUCK_AFTER_MS,
  },
});

if (!parsed.success) {
  // fail-fast: a aplicacao nao sobe com configuracao invalida
  const issues = parsed.error.issues.map((i) => `  - ${i.path.join('.')}: ${i.message}`).join('\n');
  process.stderr.write(`Configuracao invalida:\n${issues}\n`);
  process.exit(1);
}

const Config: IConfig = parsed.data;
export default Config;
