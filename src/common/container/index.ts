import 'reflect-metadata';
import { Container, ContainerModule } from 'inversify';
import { IDatabaseProvider } from '@common/providers/DatabaseProvider/IDatabaseProvider';
import DatabaseProvider from '@common/providers/DatabaseProvider/DatabaseProvider';
import UserContainer from '@modules/user/container';
import ProductContainer from '@modules/product/container';
import OrderContainer from '@modules/order/container';
import PaymentContainer from '@modules/payment/container';
import { IPaymentGatewayProvider } from '@common/providers/PaymentGatewayProvider/IPaymentGatewayProvider';
import JuntosSeFazProvider from '@common/providers/PaymentGatewayProvider/implementation/JuntosSeFazProvider';
import Types from './types';

const ProviderModule = new ContainerModule(({ bind }) => {
  bind<IDatabaseProvider>(Types.DatabaseProvider).to(DatabaseProvider).inSingletonScope();
  bind<IPaymentGatewayProvider>(Types.PaymentGatewayProvider).to(JuntosSeFazProvider).inSingletonScope();
});

// autobind: services (@injectable) sao resolvidos direto pela propria classe, sem binding explicito
const AppContainer = new Container({ autobind: true });
AppContainer.load(ProviderModule, UserContainer, ProductContainer, OrderContainer, PaymentContainer);

export { Types };
export default AppContainer;
