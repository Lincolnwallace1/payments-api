import { Router } from 'express';
import AuthenticationMiddleware from '@common/infra/http/middlewares/AuthenticationMiddleware';
import ProductController from '../controllers/ProductController';

const ProductRouter = Router();
const productController = new ProductController();

ProductRouter.get('/', productController.list);
ProductRouter.get('/:id', productController.get);
ProductRouter.post('/', AuthenticationMiddleware('ADMIN'), productController.create);
ProductRouter.patch('/:id', AuthenticationMiddleware('ADMIN'), productController.update);

export default ProductRouter;
