import { Router } from 'express';
import AuthenticationMiddleware from '@common/infra/http/middlewares/AuthenticationMiddleware';
import RequireRoleMiddleware from '@common/infra/http/middlewares/RequireRoleMiddleware';
import { UserRole } from '@modules/user/infra/typeorm/entities/User';
import PaymentController from '../controllers/PaymentController';

const PaymentRouter = Router();
const paymentController = new PaymentController();

PaymentRouter.use(AuthenticationMiddleware());
PaymentRouter.post('/', paymentController.create);
PaymentRouter.get('/', paymentController.list);
PaymentRouter.get('/:id', paymentController.get);
PaymentRouter.post('/:id/cancel', paymentController.cancel);
PaymentRouter.post('/:id/refund', RequireRoleMiddleware(UserRole.ADMIN), paymentController.refund);

export default PaymentRouter;
