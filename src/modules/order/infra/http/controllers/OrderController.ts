import { Request, Response } from 'express';
import AppContainer from '@common/container';
import { parse } from '@common/infra/http/helpers/parse';
import { IdParamSchema } from '@common/infra/http/helpers/IdParamSchema';
import { toOrderResponse } from '@modules/order/OrderMapper';
import { CreateOrderSchema, CreateOrderService } from '@modules/order/useCases/CreateOrder';
import { ListOrdersSchema, ListOrdersService } from '@modules/order/useCases/ListOrders';
import { GetOrderService } from '@modules/order/useCases/GetOrder';

class OrderController {
  async create(req: Request, res: Response) {
    const data = await parse(CreateOrderSchema.parseAsync(req.body));
    const order = await AppContainer.get(CreateOrderService).execute({ userId: req.auth!.userId, data });
    res.status(201).json(toOrderResponse(order));
  }

  async list(req: Request, res: Response) {
    const query = await parse(ListOrdersSchema.parseAsync(req.query));
    const page = await AppContainer.get(ListOrdersService).execute({ auth: req.auth!, query });
    res.json({ ...page, records: page.records.map(toOrderResponse) });
  }

  async get(req: Request, res: Response) {
    const { id } = await parse(IdParamSchema.parseAsync(req.params));
    const order = await AppContainer.get(GetOrderService).execute({ id, auth: req.auth! });
    res.json(toOrderResponse(order));
  }
}

export default OrderController;
