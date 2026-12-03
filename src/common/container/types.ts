const Types = {
  DatabaseProvider: Symbol.for('DatabaseProvider'),
  QueueProvider: Symbol.for('QueueProvider'),
  PaymentGatewayProvider: Symbol.for('PaymentGatewayProvider'),
  UserRepository: Symbol.for('UserRepository'),
  ProductRepository: Symbol.for('ProductRepository'),
  OrderRepository: Symbol.for('OrderRepository'),
  PaymentRepository: Symbol.for('PaymentRepository'),
  WebhookEventRepository: Symbol.for('WebhookEventRepository'),
};

export default Types;
