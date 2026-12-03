import 'reflect-metadata';
import { Container, ContainerModule } from 'inversify';
import { IDatabaseProvider } from '@common/providers/DatabaseProvider/IDatabaseProvider';
import DatabaseProvider from '@common/providers/DatabaseProvider/DatabaseProvider';
import Types from './types';

const ProviderModule = new ContainerModule(({ bind }) => {
  bind<IDatabaseProvider>(Types.DatabaseProvider).to(DatabaseProvider).inSingletonScope();
});

// autobind: services (@injectable) sao resolvidos direto pela propria classe, sem binding explicito
const AppContainer = new Container({ autobind: true });
AppContainer.load(ProviderModule);

export { Types };
export default AppContainer;
