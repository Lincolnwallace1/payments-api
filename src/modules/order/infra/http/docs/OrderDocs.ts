import { BearerSecurity, errorResponse, fromZod, jsonBody, jsonResponse, ref } from '@docs/helpers';
import { paginated } from '@docs/components';
import { CreateOrderSchema } from '@modules/order/useCases/CreateOrder/CreateOrderSchema';

export const OrderPaths = {
  '/orders': {
    post: {
      tags: ['Orders'],
      summary: 'Criar pedido',
      description:
        'Cria um pedido em `pending_payment`. O preco de cada item e copiado do produto no momento da compra ' +
        'e o total e calculado no servidor (o cliente nunca envia valores).',
      security: BearerSecurity,
      requestBody: jsonBody(fromZod(CreateOrderSchema), {
        pedido: {
          summary: 'Dois produtos',
          value: {
            items: [
              { productId: '1c2adeaa-19e8-43a6-bbd1-c3aa327d2b79', quantity: 2 },
              { productId: '1bc4d41c-d002-44fd-819f-1eaa5ca79f4a', quantity: 1 },
            ],
          },
        },
      }),
      responses: {
        201: jsonResponse('Pedido criado', ref('Order')),
        400: errorResponse('Dados invalidos', [['VALIDATION_ERROR', 'items']]),
        401: { $ref: '#/components/responses/Unauthorized' },
        404: errorResponse('Produto inexistente', ['PRODUCT_NOT_FOUND']),
        422: errorResponse('Produto inativo ou total acima do limite (R$ 10 milhoes)', [
          'PRODUCT_INACTIVE',
          'ORDER_TOTAL_TOO_LARGE',
        ]),
      },
    },
    get: {
      tags: ['Orders'],
      summary: 'Listar pedidos',
      description: 'Clientes veem apenas os proprios pedidos; admin ve todos.',
      security: BearerSecurity,
      parameters: [
        { $ref: '#/components/parameters/Offset' },
        { $ref: '#/components/parameters/Limit' },
        {
          name: 'status',
          in: 'query',
          schema: { type: 'string', enum: ['pending_payment', 'paid', 'cancelled', 'refunded'] },
        },
      ],
      responses: {
        200: jsonResponse('Pagina de pedidos', paginated('Order')),
        400: errorResponse('Parametros invalidos', [['VALIDATION_ERROR', 'status']]),
        401: { $ref: '#/components/responses/Unauthorized' },
      },
    },
  },
  '/orders/{id}': {
    get: {
      tags: ['Orders'],
      summary: 'Detalhar pedido',
      security: BearerSecurity,
      parameters: [{ $ref: '#/components/parameters/IdPath' }],
      responses: {
        200: jsonResponse('Pedido', ref('Order')),
        400: errorResponse('Id invalido', [['VALIDATION_ERROR', 'id']]),
        401: { $ref: '#/components/responses/Unauthorized' },
        404: errorResponse('Pedido inexistente ou de outro usuario', ['ORDER_NOT_FOUND']),
      },
    },
  },
};
