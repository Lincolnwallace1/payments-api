import { z } from 'zod';

const bool = z
  .string()
  .optional()
  .transform((v) => v === 'true');

const int = (def: number) => z.coerce.number().int().positive().default(def);

const ConfigSchema = z.object({
  env: z.enum(['development', 'test', 'production']).default('development'),
  api: z.object({
    port: int(3333),
    host: z.string().url().default('http://localhost:3333'),
    corsOrigin: z.string().default('*'),
  }),
  swagger: z.object({ enabled: bool }),
  logs: z.object({
    enabled: bool,
    level: z.enum(['error', 'warn', 'info', 'http', 'debug']).default('info'),
  }),
  postgres: z.object({
    host: z.string().min(1),
    port: int(5432),
    user: z.string().min(1),
    password: z.string().min(1),
    database: z.string().min(1),
    logging: bool,
    ssl: bool,
    // conexoes por processo: (replicas da API + workers) x poolMax deve ficar abaixo do max_connections do Postgres
    poolMax: int(10),
  }),
  rabbitmq: z.object({
    url: z.string().startsWith('amqp'),
    prefetch: int(10),
  }),
  auth: z.object({
    jwtSecret: z.string().min(32, 'AUTH_JWT_SECRET deve ter pelo menos 32 caracteres'),
    jwtExp: z.string().default('1h'),
  }),
  seed: z.object({
    adminEmail: z.string().email().default('admin@payments.local'),
    adminPassword: z.string().optional(),
  }),
  gateway: z.object({
    url: z.string().url(),
    token: z.string().default(''),
    timeoutMs: int(10000),
    rateLimitPerMin: int(110),
    maxAttempts: int(5),
    retryBaseDelayMs: int(2000),
    healthTtlMs: int(30000),
    healthTimeoutMs: int(3000),
    recoveryIntervalMs: int(30000),
    parkMaxAgeMs: int(86_400_000),
  }),
  webhook: z.object({
    secret: z.string().min(32, 'WEBHOOK_SECRET deve ter pelo menos 32 caracteres'),
    toleranceSeconds: int(300),
  }),
  worker: z.object({
    sweeperIntervalMs: int(60000),
    sweeperStuckAfterMs: int(300000),
  }),
});

export type IConfig = z.infer<typeof ConfigSchema>;
export default ConfigSchema;
