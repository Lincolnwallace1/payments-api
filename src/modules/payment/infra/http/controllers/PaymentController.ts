import { Request, Response } from 'express';
import AppContainer from '@common/container';
import { parse } from '@common/infra/http/helpers/parse';
import { IdParamSchema } from '@common/infra/http/helpers/IdParamSchema';
import {
  toGatewayAttemptResponse,
  toPaymentEventResponse,
  toPaymentResponse,
} from '@modules/payment/PaymentMapper';
import {
  CreatePaymentSchema,
  CreatePaymentService,
  IdempotencyKeySchema,
} from '@modules/payment/useCases/CreatePayment';
import { GetPaymentService } from '@modules/payment/useCases/GetPayment';
import { ListPaymentsSchema, ListPaymentsService } from '@modules/payment/useCases/ListPayments';
import { CancelPaymentService, PaymentActionSchema } from '@modules/payment/useCases/CancelPayment';
import { RefundPaymentService } from '@modules/payment/useCases/RefundPayment';

class PaymentController {
  async create(req: Request, res: Response) {
    const idempotencyKey = await parse(IdempotencyKeySchema.parseAsync(req.header('idempotency-key')));
    const data = await parse(CreatePaymentSchema.parseAsync(req.body));
    const { payment, replayed } = await AppContainer.get(CreatePaymentService).execute({
      userId: req.auth!.userId,
      idempotencyKey,
      data,
      requestId: req.id,
    });
    // 202: o pagamento foi aceito e sera processado de forma assincrona pelo worker
    res.setHeader('Location', `/api/v1/payments/${payment.id}`);
    if (replayed) res.setHeader('Idempotent-Replayed', 'true');
    res.status(replayed ? 200 : 202).json(toPaymentResponse(payment));
  }

  async get(req: Request, res: Response) {
    const { id } = await parse(IdParamSchema.parseAsync(req.params));
    const { payment, events, gatewayAttempts } = await AppContainer.get(GetPaymentService).execute({
      id,
      auth: req.auth!,
    });
    res.json({
      ...toPaymentResponse(payment),
      events: events.map(toPaymentEventResponse),
      ...(gatewayAttempts && { gatewayAttempts: gatewayAttempts.map(toGatewayAttemptResponse) }),
    });
  }

  async list(req: Request, res: Response) {
    const query = await parse(ListPaymentsSchema.parseAsync(req.query));
    const page = await AppContainer.get(ListPaymentsService).execute({ auth: req.auth!, query });
    res.json({ ...page, records: page.records.map(toPaymentResponse) });
  }

  async cancel(req: Request, res: Response) {
    const { id } = await parse(IdParamSchema.parseAsync(req.params));
    const { reason } = await parse(PaymentActionSchema.parseAsync(req.body ?? {}));
    const payment = await AppContainer.get(CancelPaymentService).execute({ id, auth: req.auth!, reason });
    res.json(toPaymentResponse(payment));
  }

  async refund(req: Request, res: Response) {
    const { id } = await parse(IdParamSchema.parseAsync(req.params));
    const { reason } = await parse(PaymentActionSchema.parseAsync(req.body ?? {}));
    const payment = await AppContainer.get(RefundPaymentService).execute({ id, reason });
    res.json(toPaymentResponse(payment));
  }
}

export default PaymentController;
