import amqplib, { Channel, ChannelModel, ConfirmChannel, RecoveringChannelModel } from 'amqplib';
import { injectable } from 'inversify';
import Config from '@config/index';
import Logger from '@common/logs';
import {
  IPublishOptions,
  IQueueProvider,
  IQueueStats,
  QueueHandler,
  QueueName,
  Queues,
} from '../IQueueProvider';

const REQUEST_ID_HEADER = 'x-request-id';
const HANDLER_RETRIES_HEADER = 'x-handler-retries';
// falhas de infraestrutura no handler (ex.: banco sem conexoes) sao retentadas antes de ir para a DLQ
const MAX_HANDLER_RETRIES = 5;
const HANDLER_RETRY_BASE_MS = 1000;

// canal fechado (reconexao/shutdown) durante o processamento: a mensagem nao confirmada sera reentregue
const settle = (fn: () => void) => {
  try {
    fn();
  } catch (err) {
    Logger.warn('queue_settle_failed', { error: (err as Error).message });
  }
};

interface IConsumer {
  queue: QueueName;
  handler: QueueHandler<unknown>;
  prefetch: number;
}

/**
 * Topologia:
 *   payments.process                 fila principal (DLX -> payments.process.dlq)
 *   payments.process.retry.<ms>      filas de espera com TTL fixo, sem consumidores;
 *                                    ao expirar, a mensagem volta para payments.process
 *   payments.process.dlq             mensagens rejeitadas definitivamente
 * Uma fila por nivel de atraso evita o bloqueio de cabeca de fila do TTL por mensagem.
 */
@injectable()
class RabbitMQProvider implements IQueueProvider {
  private connection: RecoveringChannelModel | null = null;
  private publishChannel: ConfirmChannel | null = null;
  private connected = false;
  private readonly consumers: IConsumer[] = [];
  private readonly retryQueues = new Set<string>();
  private readonly consumerChannels: { channel: Channel; tag: string }[] = [];
  private inflight = 0;

  async connect(): Promise<void> {
    if (this.connection) return;

    this.connection = await amqplib.connect(Config.rabbitmq.url, {
      recovery: {
        initialDelay: 500,
        maxDelay: 10_000,
        initialMaxRetries: 10,
        // executado a cada (re)conexao: recria topologia, canal de publicacao e consumidores
        setup: async (model: ChannelModel) => {
          const ch = await model.createConfirmChannel();
          await ch.assertQueue(Queues.PAYMENT_PROCESS_DLQ, { durable: true });
          await ch.assertQueue(Queues.PAYMENT_PROCESS, {
            durable: true,
            arguments: {
              'x-dead-letter-exchange': '',
              'x-dead-letter-routing-key': Queues.PAYMENT_PROCESS_DLQ,
            },
          });
          this.retryQueues.clear();
          this.publishChannel = ch;
          for (const consumer of this.consumers) await this.startConsumer(model, consumer);
        },
      },
    });

    this.connection.on('connect', () => {
      this.connected = true;
      Logger.info('rabbitmq_connected');
    });
    this.connection.on('disconnect', (err: Error) => {
      this.connected = false;
      Logger.warn('rabbitmq_disconnected', { error: err?.message });
    });
    this.connection.on('error', (err: Error) => Logger.error('rabbitmq_error', { error: err.message }));
    this.connected = true;
  }

  async publish<T>(
    queue: QueueName,
    body: T,
    { delayMs = 0, requestId }: IPublishOptions = {},
  ): Promise<void> {
    const headers = requestId ? { [REQUEST_ID_HEADER]: requestId } : {};
    await this.send(queue, Buffer.from(JSON.stringify(body)), headers, delayMs);
  }

  async stats(): Promise<IQueueStats[]> {
    const ch = this.publishChannel;
    if (!ch) throw new Error('RabbitMQ nao conectado');
    const result: IQueueStats[] = [];
    for (const queue of [Queues.PAYMENT_PROCESS, Queues.PAYMENT_PROCESS_DLQ]) {
      const { messageCount, consumerCount } = await ch.checkQueue(queue);
      result.push({ queue, messages: messageCount, consumers: consumerCount });
    }
    return result;
  }

  private async send(queue: QueueName, content: Buffer, headers: Record<string, unknown>, delayMs: number) {
    const ch = this.publishChannel;
    if (!ch) throw new Error('RabbitMQ nao conectado');

    const target = delayMs > 0 ? await this.retryQueue(ch, queue, delayMs) : queue;
    ch.sendToQueue(target, content, { persistent: true, contentType: 'application/json', headers });
    // confirm channel: so retorna quando o broker confirmou a gravacao
    await ch.waitForConfirms();
  }

  async consume<T>(queue: QueueName, handler: QueueHandler<T>, prefetch: number): Promise<void> {
    const consumer = { queue, handler: handler as QueueHandler<unknown>, prefetch };
    this.consumers.push(consumer);
    if (!this.connection) throw new Error('RabbitMQ nao conectado');
    // consumidores registrados depois da conexao: inicia agora (o setup cuida das reconexoes)
    await this.startConsumer(this.connection, consumer);
  }

  ping(): boolean {
    return this.connected;
  }

  /**
   * Encerramento gracioso: para de receber mensagens e aguarda as que estao em processamento
   * (ate `timeoutMs`). Mensagens nao confirmadas sao reentregues pelo broker.
   */
  async close(timeoutMs = 25_000): Promise<void> {
    for (const { channel, tag } of this.consumerChannels.splice(0)) {
      await channel.cancel(tag).catch(() => undefined);
    }
    const deadline = Date.now() + timeoutMs;
    while (this.inflight > 0 && Date.now() < deadline) await new Promise((r) => setTimeout(r, 50));
    if (this.inflight > 0) Logger.warn('queue_close_with_inflight', { inflight: this.inflight });

    await this.connection?.close().catch(() => undefined);
    this.connection = null;
    this.publishChannel = null;
    this.connected = false;
  }

  private async startConsumer(
    model: { createChannel(): Promise<Channel> },
    { queue, handler, prefetch }: IConsumer,
  ): Promise<void> {
    const ch = await model.createChannel();
    await ch.prefetch(prefetch);
    const { consumerTag } = await ch.consume(queue, async (msg) => {
      if (!msg) return;
      this.inflight += 1;
      const headers = msg.properties.headers ?? {};
      let body: unknown;
      try {
        body = JSON.parse(msg.content.toString());
      } catch {
        // mensagem malformada nunca sera processada: direto para a DLQ
        Logger.error('queue_poison_message', { queue });
        settle(() => ch.nack(msg, false, false));
        this.inflight -= 1;
        return;
      }

      try {
        const requestId = headers[REQUEST_ID_HEADER] as string | undefined;
        await handler({ body, requestId });
        settle(() => ch.ack(msg));
      } catch (err) {
        // o handler trata os erros de negocio/gateway; aqui chegam falhas de infraestrutura
        // (banco indisponivel, pool esgotado...): retenta com backoff e so depois envia para a DLQ
        const retries = Number(headers[HANDLER_RETRIES_HEADER] ?? 0);
        const error = (err as Error).message;
        if (retries < MAX_HANDLER_RETRIES) {
          const delayMs = HANDLER_RETRY_BASE_MS * 2 ** retries;
          try {
            await this.send(
              queue,
              msg.content,
              { ...headers, [HANDLER_RETRIES_HEADER]: retries + 1 },
              delayMs,
            );
            Logger.warn('queue_handler_retry', { queue, retries: retries + 1, delayMs, error });
            settle(() => ch.ack(msg));
          } catch {
            // sem conseguir republicar: devolve para a fila (sera reentregue)
            settle(() => ch.nack(msg, false, true));
          }
          return;
        }
        Logger.error('queue_handler_failed', { queue, retries, error });
        settle(() => ch.nack(msg, false, false));
      } finally {
        this.inflight -= 1;
      }
    });
    this.consumerChannels.push({ channel: ch, tag: consumerTag });
    Logger.info('queue_consumer_started', { queue, prefetch });
  }

  private async retryQueue(ch: ConfirmChannel, queue: QueueName, delayMs: number): Promise<string> {
    const name = `${queue}.retry.${delayMs}`;
    if (!this.retryQueues.has(name)) {
      await ch.assertQueue(name, {
        durable: true,
        arguments: {
          'x-message-ttl': delayMs,
          'x-dead-letter-exchange': '',
          'x-dead-letter-routing-key': queue,
        },
      });
      this.retryQueues.add(name);
    }
    return name;
  }
}

export default RabbitMQProvider;
