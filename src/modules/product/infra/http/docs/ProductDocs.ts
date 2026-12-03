import { BearerSecurity, errorResponse, fromZod, jsonBody, jsonResponse, ref } from '@docs/helpers';
import { paginated } from '@docs/components';
import { CreateProductSchema } from '@modules/product/useCases/CreateProduct/CreateProductSchema';
import { UpdateProductSchema } from '@modules/product/useCases/UpdateProduct/UpdateProductSchema';

const notFound = errorResponse('Produto nao encontrado ou inativo', ['PRODUCT_NOT_FOUND']);

export const ProductPaths = {
  '/products': {
    get: {
      tags: ['Products'],
      summary: 'Listar produtos (vitrine)',
      description: 'Lista publica dos produtos ativos, do mais recente para o mais antigo.',
      parameters: [
        { $ref: '#/components/parameters/Offset' },
        { $ref: '#/components/parameters/Limit' },
        {
          name: 'search',
          in: 'query',
          schema: { type: 'string', maxLength: 120 },
          description: 'Busca por nome',
        },
      ],
      responses: {
        200: jsonResponse('Pagina de produtos', paginated('Product')),
        400: errorResponse('Parametros invalidos', [['VALIDATION_ERROR', 'limit']]),
      },
    },
    post: {
      tags: ['Products'],
      summary: 'Criar produto (admin)',
      security: BearerSecurity,
      requestBody: jsonBody(fromZod(CreateProductSchema), {
        ebook: {
          summary: 'E-book',
          value: { name: 'E-book: Testes com Jest', description: 'PDF, 200 paginas', priceCents: 3990 },
        },
      }),
      responses: {
        201: jsonResponse('Produto criado', ref('Product')),
        400: errorResponse('Dados invalidos', [['VALIDATION_ERROR', 'priceCents']]),
        401: { $ref: '#/components/responses/Unauthorized' },
        403: { $ref: '#/components/responses/Forbidden' },
      },
    },
  },
  '/products/{id}': {
    parameters: [{ $ref: '#/components/parameters/IdPath' }],
    get: {
      tags: ['Products'],
      summary: 'Detalhar produto',
      responses: {
        200: jsonResponse('Produto', ref('Product')),
        400: errorResponse('Id invalido', [['VALIDATION_ERROR', 'id']]),
        404: notFound,
      },
    },
    patch: {
      tags: ['Products'],
      summary: 'Atualizar produto (admin)',
      description: 'Atualizacao parcial. Use `active: false` para retirar o produto da vitrine.',
      security: BearerSecurity,
      requestBody: jsonBody(fromZod(UpdateProductSchema), {
        preco: { summary: 'Alterar preco', value: { priceCents: 5990 } },
        desativar: { summary: 'Desativar', value: { active: false } },
      }),
      responses: {
        200: jsonResponse('Produto atualizado', ref('Product')),
        400: errorResponse('Dados invalidos', [['VALIDATION_ERROR', 'priceCents']]),
        401: { $ref: '#/components/responses/Unauthorized' },
        403: { $ref: '#/components/responses/Forbidden' },
        404: errorResponse('Produto nao encontrado', ['PRODUCT_NOT_FOUND']),
      },
    },
  },
};
