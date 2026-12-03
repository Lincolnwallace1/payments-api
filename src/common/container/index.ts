import 'reflect-metadata';
import { Container, ContainerModule } from 'inversify';
import { IDatabaseProvider } from '@common/providers/DatabaseProvider/IDatabaseProvider';
import DatabaseProvider from '@common/providers/DatabaseProvider/DatabaseProvider';
import UserContainer from '@modules/user/container';
import ProductContainer from '@modules/product/container';
import OrderContainer from '@modules/order/container';
import PaymentContainer from '@modules/payment/container';
import WebhookContainer from '@modules/webhook/container';
import { IPaymentGatewayProvider } from '@common/providers/PaymentGatewayProvider/IPaymentGatewayProvider';
import JuntosSeFazProvider from '@common/providers/PaymentGatewayProvider/implementation/JuntosSeFazProvider';
import GatewayHealthService from '@common/providers/PaymentGatewayProvider/GatewayHealthService';
import { IQueueProvider } from '@common/providers/QueueProvider/IQueueProvider';
import RabbitMQProvider from '@common/providers/QueueProvider/implementation/RabbitMQProvider';
import Types from './types';

const ProviderModule = new ContainerModule(({ bind }) => {
  bind<IDatabaseProvider>(Types.DatabaseProvider).to(DatabaseProvider).inSingletonScope();
  bind<IQueueProvider>(Types.QueueProvider).to(RabbitMQProvider).inSingletonScope();
  bind<IPaymentGatewayProvider>(Types.PaymentGatewayProvider).to(JuntosSeFazProvider).inSingletonScope();
  // singleton: o estado de saude (cache/circuito) e compartilhado no processo
  bind(GatewayHealthService).toSelf().inSingletonScope();
});

// autobind: services (@injectable) sao resolvidos direto pela propria classe, sem binding explicito
const AppContainer = new Container({ autobind: true });
AppContainer.load(
  ProviderModule,
  UserContainer,
  ProductContainer,
  OrderContainer,
  PaymentContainer,
  WebhookContainer,
);

export { Types };
export default AppContainer;
