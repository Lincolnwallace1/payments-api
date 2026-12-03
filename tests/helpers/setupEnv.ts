// variaveis minimas para carregar a configuracao nos testes (nao sobrescreve as definidas pelo ambiente)
const defaults: Record<string, string> = {
  NODE_ENV: 'test',
  LOGS_ENABLED: 'false',
  API_HOST: 'http://localhost:3333',
  SWAGGER_ENABLED: 'false',
  POSTGRES_HOST: 'localhost',
  POSTGRES_PORT: '5432',
  POSTGRES_USER: 'test',
  POSTGRES_PASSWORD: 'test',
  POSTGRES_DATABASE: 'test',
  RABBITMQ_URL: 'amqp://guest:guest@localhost:5672',
  AUTH_JWT_SECRET: 'test-jwt-secret-with-at-least-32-characters!!',
  WEBHOOK_SECRET: 'test-webhook-secret-with-at-least-32-chars!!',
  JUNTOS_API_URL: 'http://gateway.test/api/v1',
  JUNTOS_API_TOKEN: 'test-token',
  JUNTOS_TIMEOUT_MS: '1000',
  GATEWAY_RATE_LIMIT_PER_MIN: '60000',
  GATEWAY_MAX_ATTEMPTS: '3',
  GATEWAY_RETRY_BASE_DELAY_MS: '50',
  SEED_ADMIN_PASSWORD: 'Admin@12345',
  GATEWAY_SIMULATION_ENABLED: 'true',
  GATEWAY_CIRCUIT_FAILURE_THRESHOLD: '5',
  GATEWAY_CIRCUIT_COOLDOWN_MS: '60000',
  GATEWAY_HALF_OPEN_BATCH: '2',
};

for (const [key, value] of Object.entries(defaults)) process.env[key] ??= value;
