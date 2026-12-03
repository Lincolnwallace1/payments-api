import { existsSync, readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';

// testes contra o sandbox real usam as credenciais do .env local
// (parse manual: o jest isola o process.env de cada teste)
if (existsSync('.env')) {
  for (const [key, value] of Object.entries(parseEnv(readFileSync('.env', 'utf8'))))
    process.env[key] ??= value;
}
process.env.LOGS_ENABLED = 'false';
