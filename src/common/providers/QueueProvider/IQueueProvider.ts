export const Queues = {
  PAYMENT_PROCESS: 'payments.process',
  PAYMENT_PROCESS_DLQ: 'payments.process.dlq',
} as const;

export type QueueName = (typeof Queues)[keyof typeof Queues];

export interface IQueueMessage<T> {
  body: T;
  requestId?: string; // id da requisicao HTTP que originou a mensagem (rastreio ponta a ponta)
}

export interface IPublishOptions {
  delayMs?: number; // > 0: a mensagem passa por uma fila de espera antes de voltar a fila principal
  requestId?: string;
}

export interface IQueueStats {
  queue: string;
  messages: number;
  consumers: number;
}

export type QueueHandler<T> = (message: IQueueMessage<T>) => Promise<void>;

export interface IQueueProvider {
  connect(): Promise<void>;
  publish<T>(queue: QueueName, body: T, options?: IPublishOptions): Promise<void>;
  consume<T>(queue: QueueName, handler: QueueHandler<T>, prefetch: number): Promise<void>;
  stats(): Promise<IQueueStats[]>;
  ping(): boolean;
  close(timeoutMs?: number): Promise<void>;
}
