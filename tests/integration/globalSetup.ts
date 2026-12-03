import net from 'node:net';
import { PostgreSqlContainer } from '@testcontainers/postgresql';
import { RabbitMQContainer } from '@testcontainers/rabbitmq';

const freePort = () =>
  new Promise<number>((resolve) => {
    const srv = net.createServer().listen(0, () => {
      const { port } = srv.address() as net.AddressInfo;
      srv.close(() => resolve(port));
    });
  });

export default async () => {
  const [postgres, rabbit, gatewayPort] = await Promise.all([
    new PostgreSqlContainer('postgres:16-alpine')
      .withDatabase('payments_test')
      .withUsername('test')
      .withPassword('test')
      .start(),
    new RabbitMQContainer('rabbitmq:3-alpine').start(),
    freePort(),
  ]);

  // as variaveis sao herdadas pelos testes (a configuracao e lida na importacao)
  Object.assign(process.env, {
    POSTGRES_HOST: postgres.getHost(),
    POSTGRES_PORT: String(postgres.getPort()),
    POSTGRES_USER: 'test',
    POSTGRES_PASSWORD: 'test',
    POSTGRES_DATABASE: 'payments_test',
    RABBITMQ_URL: rabbit.getAmqpUrl(),
    FAKE_GATEWAY_PORT: String(gatewayPort),
    JUNTOS_API_URL: `http://127.0.0.1:${gatewayPort}/api/v1`,
  });

  (globalThis as Record<string, unknown>).__CONTAINERS__ = [postgres, rabbit];
};
