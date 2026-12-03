import 'reflect-metadata';
import { DataSource } from 'typeorm';
import Config from '@config/index';
import Entities from './entities';
import Migrations from '@config/migrations';

const AppDataSource = new DataSource({
  type: 'postgres',
  host: Config.postgres.host,
  port: Config.postgres.port,
  username: Config.postgres.user,
  password: Config.postgres.password,
  database: Config.postgres.database,
  ssl: Config.postgres.ssl
    ? {
        rejectUnauthorized: Config.postgres.sslRejectUnauthorized,
        ...(Config.postgres.sslCa && { ca: Config.postgres.sslCa }),
      }
    : false,
  logging: Config.postgres.logging,
  synchronize: false,
  uuidExtension: 'pgcrypto',
  entities: Entities,
  migrations: Migrations,
  extra: { max: Config.postgres.poolMax },
});

export default AppDataSource;
