import { TestContext } from '../helpers/TestContext';
import { UserRole } from '@modules/user/infra/typeorm/entities/User';

const ctx = new TestContext();
beforeAll(() => ctx.start());
afterAll(() => ctx.stop());
beforeEach(() => ctx.reset());

describe('Auth', () => {
  it('cadastra, rejeita email duplicado e autentica', async () => {
    const body = { name: 'Maria', email: 'Maria@Email.com', password: 'senha1234' };
    const created = await ctx.http().post('/api/v1/auth/register').send(body).expect(201);
    expect(created.body).toMatchObject({ email: 'maria@email.com', role: 'customer' });
    expect(created.body).not.toHaveProperty('passwordHash');

    const dup = await ctx.http().post('/api/v1/auth/register').send(body).expect(409);
    expect(dup.body.errors[0].code).toBe('USER_EMAIL_IN_USE');

    const login = await ctx
      .http()
      .post('/api/v1/auth/login')
      .send({ email: 'maria@email.com', password: 'senha1234' });
    expect(login.status).toBe(200);
    expect(login.body.accessToken).toEqual(expect.any(String));
  });

  it('valida campos e senha fraca', async () => {
    const res = await ctx
      .http()
      .post('/api/v1/auth/register')
      .send({ name: 'M', email: 'x', password: 'abc' })
      .expect(400);
    expect(res.body.errors.map((e: { field: string }) => e.field)).toEqual(
      expect.arrayContaining(['name', 'email', 'password']),
    );
  });

  it('rejeita credenciais invalidas e token invalido', async () => {
    await ctx
      .http()
      .post('/api/v1/auth/login')
      .send({ email: 'nao@existe.com', password: 'senha1234' })
      .expect(401);
    const res = await ctx
      .http()
      .get('/api/v1/orders')
      .set('Authorization', 'Bearer token.invalido')
      .expect(401);
    expect(res.body.errors[0].code).toBe('AUTH_TOKEN_INVALID');
    await ctx.http().get('/api/v1/orders').expect(401);
  });

  it('retorna 400 para JSON malformado e 404 para rota inexistente', async () => {
    await ctx
      .http()
      .post('/api/v1/auth/login')
      .set('content-type', 'application/json')
      .send('{ruim')
      .expect(400);
    await ctx.http().get('/api/v1/nao-existe').expect(404);
  });
});

describe('Produtos', () => {
  it('somente admin cria produtos; vitrine lista apenas ativos', async () => {
    const admin = await ctx.createUser(UserRole.ADMIN);
    const customer = await ctx.createUser();

    await ctx
      .http()
      .post('/api/v1/products')
      .set(customer.auth)
      .send({ name: 'Curso', priceCents: 1000 })
      .expect(403);
    await ctx
      .http()
      .post('/api/v1/products')
      .set(admin.auth)
      .send({ name: 'Curso', priceCents: 10.5 })
      .expect(400);
    const created = await ctx
      .http()
      .post('/api/v1/products')
      .set(admin.auth)
      .send({ name: 'Curso', priceCents: 1000 });
    expect(created.status).toBe(201);

    await ctx
      .http()
      .patch(`/api/v1/products/${created.body.id}`)
      .set(admin.auth)
      .send({ active: false })
      .expect(200);
    await ctx.createProduct(2000);

    const list = await ctx.http().get('/api/v1/products').expect(200);
    expect(list.body.metadata.total).toBe(1);
    await ctx.http().get(`/api/v1/products/${created.body.id}`).expect(404);
  });
});

describe('Pedidos', () => {
  it('calcula o total no servidor e isola pedidos entre usuarios', async () => {
    const maria = await ctx.createUser();
    const joao = await ctx.createUser();
    const order = await ctx.createOrder(maria.auth, 2990, 3);

    expect(order).toMatchObject({ totalCents: 8970, status: 'pending_payment' });
    await ctx.http().get(`/api/v1/orders/${order.id}`).set(joao.auth).expect(404);
    const mine = await ctx.http().get('/api/v1/orders').set(joao.auth).expect(200);
    expect(mine.body.metadata.total).toBe(0);
  });

  it('rejeita produto inativo ou inexistente', async () => {
    const maria = await ctx.createUser();
    const inactive = await ctx.createProduct(1000, false);
    const res = await ctx
      .http()
      .post('/api/v1/orders')
      .set(maria.auth)
      .send({ items: [{ productId: inactive.id, quantity: 1 }] })
      .expect(422);
    expect(res.body.errors[0].code).toBe('PRODUCT_INACTIVE');

    await ctx
      .http()
      .post('/api/v1/orders')
      .set(maria.auth)
      .send({ items: [{ productId: '00000000-0000-4000-8000-000000000000', quantity: 1 }] })
      .expect(404);
  });
});
