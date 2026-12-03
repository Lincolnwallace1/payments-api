import { Router } from 'express';
import AuthenticationMiddleware from '@common/infra/http/middlewares/AuthenticationMiddleware';
import PaymentController from '../controllers/PaymentController';

const PaymentRouter = Router();
const paymentController = new PaymentController();

PaymentRouter.use(AuthenticationMiddleware());
PaymentRouter.post('/', paymentController.create);
PaymentRouter.get('/', paymentController.list);
PaymentRouter.get('/:id', paymentController.get);

export default PaymentRouter;
