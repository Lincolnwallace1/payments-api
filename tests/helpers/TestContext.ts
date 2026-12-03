import 'reflect-metadata';
import amqplib from 'amqplib';
import request from 'supertest';
import { Express } from 'express';
import AppDataSource from '@common/infra/typeorm';
import AppContainer, { Types } from '@common/container';
import { IQueueProvider, Queues } from '@common/providers/QueueProvider/IQueueProvider';
import { createApp } from '@common/infra/http/app';
import { ProcessPaymentService } from '@modules/payment/useCases/ProcessPayment';
import type { IProcessPaymentMessage } from '@modules/payment/domain/PaymentMessages';
import Product from '@modules/product/infra/typeorm/entities/Product';
import User, { UserRole } from '@modules/user/infra/typeorm/entities/User';
import argon2 from 'argon2';
import { FakeHttpServer } from './FakeHttpServer';

const TABLES =
  'webhook_events, gateway_attempts, payment_events, payments, order_items, orders, products, users';

/**
 * Sobe a aplicacao real (Express + Postgres + RabbitMQ) e um gateway falso local.
 * O worker roda no mesmo processo, consumindo a fila real.
 */
export class TestContext {
  public app: Express;
  public gateway = new FakeHttpServer();
  private queue: IQueueProvider;
  private workerStarted = false;

  async start(): Promise<void> {
    if (!AppDataSource.isInitialized) await AppDataSource.initialize();
    await AppDataSource.runMigrations();
    this.queue = AppContainer.get<IQueueProvider>(Types.QueueProvider);
    await this.queue.connect();
    await this.gateway.start(Number(process.env.FAKE_GATEWAY_PORT));
    this.app = createApp();
  }

  async stop(): Promise<void> {
    await this.gateway.stop();
    await this.queue.close();
    await AppDataSource.destroy();
  }

  async reset(): Promise<void> {
    await this.purgeQueues();
    // o worker pode estar finalizando um pagamento do teste anterior: deadlock (40P01) e tentado de novo
    for (let attempt = 1; ; attempt += 1) {
      try {
        await AppDataSource.query(`TRUNCATE ${TABLES} RESTART IDENTITY CASCADE`);
        break;
      } catch (err) {
        if ((err as { driverError?: { code?: string } }).driverError?.code !== '40P01' || attempt >= 5)
          throw err;
        await new Promise((r) => setTimeout(r, 100));
      }
    }
    this.gateway.requests.splice(0);
    this.useDefaultGateway();
  }

  /** gateway padrao: cria pagamentos com o status pedido em `status` (como o sandbox) */
  useDefaultGateway(): void {
    this.gateway.respond((req) => {
      if (req.method === 'GET') return { status: 200, body: { simulated: true, data: [], total: 0 } };
      const action = req.url.match(/\/payments\/([^/]+)\/(\w+)$/);
      if (action) {
        const status =
          ({ cancel: 'cancelled', refund: 'refunded', expire: 'expired' } as Record<string, string>)[
            action[2]
          ] ?? action[2];
        return { status: 200, body: { id: action[1], status } };
      }
      const id = `payments_${Math.random().toString(16).slice(2, 18)}`;
      return {
        status: 201,
        body: { ...req.body, id, status: req.body?.status ?? 'pending', pix_code: `SIMULATED_PIX_${id}` },
      };
    });
  }

  /** worker no mesmo processo; `consumers` > 1 simula varios workers consumindo a mesma fila */
  startWorker(consumers = 1): void {
    if (this.workerStarted) return;
    this.workerStarted = true;
    const service = AppContainer.get(ProcessPaymentService);
    for (let i = 0; i < consumers; i += 1) {
      void this.queue.consume<IProcessPaymentMessage>(
        Queues.PAYMENT_PROCESS,
        ({ body }) => service.execute(body),
        10,
      );
    }
  }

  /** cobrancas enviadas ao gateway (POST /payments): a metrica que revela cobranca dupla */
  gatewayCharges(): number {
    return this.gateway.requests.filter((r) => r.method === 'POST' && r.url === '/api/v1/payments').length;
  }

  gatewayCalls(suffix: string): number {
    return this.gateway.requests.filter((r) => r.method === 'POST' && r.url.endsWith(suffix)).length;
  }

  http() {
    return request(this.app);
  }

  // ---------- fabricas ----------

  async createUser(
    role: UserRole = UserRole.CUSTOMER,
    email = `user-${Math.random().toString(36).slice(2)}@test.com`,
  ) {
    const password = 'senha1234';
    await AppDataSource.getRepository(User).save({
      name: 'Usuario Teste',
      email,
      passwordHash: await argon2.hash(password),
      role,
    });
    const res = await this.http().post('/api/v1/auth/login').send({ email, password }).expect(200);
    return {
      email,
      token: res.body.accessToken as string,
      auth: { Authorization: `Bearer ${res.body.accessToken}` },
    };
  }

  async createProduct(priceCents = 4990, active = true) {
    return AppDataSource.getRepository(Product).save({ name: `Produto ${priceCents}`, priceCents, active });
  }

  async createOrder(auth: Record<string, string>, priceCents = 4990, quantity = 1) {
    const product = await this.createProduct(priceCents);
    const res = await this.http()
      .post('/api/v1/orders')
      .set(auth)
      .send({ items: [{ productId: product.id, quantity }] })
      .expect(201);
    return res.body as { id: string; totalCents: number; status: string };
  }

  createPayment(
    auth: Record<string, string>,
    orderId: string,
    simulate?: string,
    key = `key-${Math.random()}`,
  ) {
    return this.http()
      .post('/api/v1/payments')
      .set(auth)
      .set('Idempotency-Key', key)
      .send({ orderId, method: 'pix', ...(simulate && { simulate }) });
  }

  async getPayment(auth: Record<string, string>, id: string) {
    return (await this.http().get(`/api/v1/payments/${id}`).set(auth).expect(200)).body;
  }

  /** aguarda o pagamento chegar a um dos status (processamento assincrono) */
  async waitForStatus(auth: Record<string, string>, id: string, statuses: string[], timeoutMs = 10000) {
    const deadline = Date.now() + timeoutMs;
    for (;;) {
      const payment = await this.getPayment(auth, id);
      if (statuses.includes(payment.status)) return payment;
      if (Date.now() > deadline) throw new Error(`timeout aguardando ${statuses} (atual: ${payment.status})`);
      await new Promise((r) => setTimeout(r, 100));
    }
  }

  private async purgeQueues(): Promise<void> {
    const conn = await amqplib.connect(process.env.RABBITMQ_URL!);
    const ch = await conn.createChannel();
    for (const q of [Queues.PAYMENT_PROCESS, Queues.PAYMENT_PROCESS_DLQ])
      await ch.purgeQueue(q).catch(() => undefined);
    await conn.close();
  }
}
