export const Queues = {
  PAYMENT_PROCESS: 'payments.process',
  PAYMENT_PROCESS_DLQ: 'payments.process.dlq',
} as const;

export type QueueName = (typeof Queues)[keyof typeof Queues];

export interface IQueueMessage<T> {
  body: T;
  attempt: number; // 1 na primeira entrega; incrementado a cada retry
}

export interface IPublishOptions {
  attempt?: number;
  delayMs?: number; // > 0: a mensagem passa por uma fila de espera antes de voltar a fila principal
}

export type QueueHandler<T> = (message: IQueueMessage<T>) => Promise<void>;

export interface IQueueProvider {
  connect(): Promise<void>;
  publish<T>(queue: QueueName, body: T, options?: IPublishOptions): Promise<void>;
  consume<T>(queue: QueueName, handler: QueueHandler<T>, prefetch: number): Promise<void>;
  ping(): boolean;
  close(): Promise<void>;
}
