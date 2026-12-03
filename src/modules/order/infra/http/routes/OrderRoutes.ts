import { Router } from 'express';
import AuthenticationMiddleware from '@common/infra/http/middlewares/AuthenticationMiddleware';
import OrderController from '../controllers/OrderController';

const OrderRouter = Router();
const orderController = new OrderController();

OrderRouter.use(AuthenticationMiddleware());
OrderRouter.post('/', orderController.create);
OrderRouter.get('/', orderController.list);
OrderRouter.get('/:id', orderController.get);

export default OrderRouter;
