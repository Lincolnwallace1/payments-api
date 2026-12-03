import { errorResponse, fromZod, jsonBody, jsonResponse, ref } from '@docs/helpers';
import { RegisterSchema } from '@modules/auth/useCases/Register/RegisterSchema';
import { LoginSchema } from '@modules/auth/useCases/Login/LoginSchema';

const tooMany = errorResponse('Limite de tentativas excedido (20 por IP a cada 15 min)', [
  'TOO_MANY_REQUESTS',
]);

export const AuthPaths = {
  '/auth/register': {
    post: {
      tags: ['Auth'],
      summary: 'Cadastrar cliente',
      description: 'Cria um usuario com perfil `customer`. A senha e armazenada com hash argon2id.',
      requestBody: jsonBody(fromZod(RegisterSchema), {
        valido: {
          summary: 'Cadastro valido',
          value: { name: 'Maria Silva', email: 'maria@email.com', password: 'senha1234' },
        },
      }),
      responses: {
        201: jsonResponse('Usuario criado', ref('User'), {
          id: '3f9a1c2e-6b7d-4e8f-9a0b-1c2d3e4f5a6b',
          name: 'Maria Silva',
          email: 'maria@email.com',
          role: 'customer',
          createdAt: '2026-12-03T12:00:00.000Z',
        }),
        400: errorResponse('Dados invalidos', [['VALIDATION_ERROR', 'password'], 'MALFORMED_JSON']),
        409: errorResponse('Email ja cadastrado', ['USER_EMAIL_IN_USE']),
        429: tooMany,
      },
    },
  },
  '/auth/login': {
    post: {
      tags: ['Auth'],
      summary: 'Autenticar',
      description:
        'Retorna um JWT (HS256) para o header `Authorization: Bearer <token>`. ' +
        'Usuarios de teste criados pelo seed: `admin@payments.local` (senha em `SEED_ADMIN_PASSWORD`).',
      requestBody: jsonBody(fromZod(LoginSchema), {
        cliente: { summary: 'Cliente', value: { email: 'maria@email.com', password: 'senha1234' } },
        admin: { summary: 'Admin (seed)', value: { email: 'admin@payments.local', password: 'Admin@12345' } },
      }),
      responses: {
        200: jsonResponse('Autenticado', ref('Token')),
        400: errorResponse('Dados invalidos', [['VALIDATION_ERROR', 'email']]),
        401: errorResponse('Credenciais invalidas', ['AUTH_INVALID_CREDENTIALS']),
        429: tooMany,
      },
    },
  },
};
