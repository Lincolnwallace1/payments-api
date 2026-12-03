import 'reflect-metadata';
import argon2 from 'argon2';
import Config from '@config/index';
import Logger from '@common/logs';
import AppDataSource from '@common/infra/typeorm';
import User, { UserRole } from '@modules/user/infra/typeorm/entities/User';
import Product from '@modules/product/infra/typeorm/entities/Product';

const PRODUCTS = [
  { name: 'E-book: Node.js na Pratica', description: 'E-book em PDF com 320 paginas.', priceCents: 4990 },
  { name: 'Curso: APIs REST com TypeScript', description: 'Curso em video, 12 horas.', priceCents: 19990 },
  { name: 'Template: Dashboard Admin', description: 'Template Figma + React.', priceCents: 8900 },
  {
    name: 'Licenca: Plugin de Relatorios (1 ano)',
    description: 'Chave de licenca anual.',
    priceCents: 29900,
  },
];

// seed idempotente: pode ser executado varias vezes sem duplicar dados
const seed = async () => {
  await AppDataSource.initialize();

  if (!Config.seed.adminPassword) {
    Logger.warn('seed_admin_skipped', { reason: 'SEED_ADMIN_PASSWORD nao definido' });
  } else {
    const users = AppDataSource.getRepository(User);
    if (!(await users.findOne({ where: { email: Config.seed.adminEmail } }))) {
      await users.save(
        users.create({
          name: 'Administrador',
          email: Config.seed.adminEmail,
          passwordHash: await argon2.hash(Config.seed.adminPassword),
          role: UserRole.ADMIN,
        }),
      );
      Logger.info('seed_admin_created', { email: Config.seed.adminEmail });
    }
  }

  const products = AppDataSource.getRepository(Product);
  for (const p of PRODUCTS) {
    if (!(await products.findOne({ where: { name: p.name } }))) await products.save(products.create(p));
  }
  Logger.info('seed_products_ok', { count: PRODUCTS.length });

  await AppDataSource.destroy();
};

seed().catch((err) => {
  Logger.error('seed_failed', { error: (err as Error).message });
  process.exit(1);
});
