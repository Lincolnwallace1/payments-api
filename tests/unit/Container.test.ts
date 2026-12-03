import 'reflect-metadata';
import AppContainer from '@common/container';
import { ProcessPaymentService } from '@modules/payment/useCases/ProcessPayment';
import { CreatePaymentService } from '@modules/payment/useCases/CreatePayment';

describe('Container de DI', () => {
  it('resolve os services com suas dependencias', () => {
    expect(AppContainer.get(CreatePaymentService)).toBeInstanceOf(CreatePaymentService);
    expect(AppContainer.get(ProcessPaymentService)).toBeInstanceOf(ProcessPaymentService);
  });
});
