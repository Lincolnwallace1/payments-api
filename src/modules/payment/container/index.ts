import { ContainerModule } from 'inversify';
import Types from '@common/container/types';
import { IPaymentRepository } from '@modules/payment/repositories/IPaymentRepository';
import PaymentRepository from '@modules/payment/infra/typeorm/repositories/PaymentRepository';

const PaymentContainer = new ContainerModule(({ bind }) => {
  bind<IPaymentRepository>(Types.PaymentRepository).to(PaymentRepository).inSingletonScope();
});

export default PaymentContainer;
