import User from '@modules/user/infra/typeorm/entities/User';
import Product from '@modules/product/infra/typeorm/entities/Product';
import Order from '@modules/order/infra/typeorm/entities/Order';
import OrderItem from '@modules/order/infra/typeorm/entities/OrderItem';
import Payment from '@modules/payment/infra/typeorm/entities/Payment';
import PaymentEvent from '@modules/payment/infra/typeorm/entities/PaymentEvent';
import GatewayAttempt from '@modules/payment/infra/typeorm/entities/GatewayAttempt';
import WebhookEvent from '@modules/webhook/infra/typeorm/entities/WebhookEvent';

export default [User, Product, Order, OrderItem, Payment, PaymentEvent, GatewayAttempt, WebhookEvent];
