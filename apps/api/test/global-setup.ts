import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

export const TEST_DB_NAME = 'marketplace_test';

export function testDatabaseUrl(base = process.env.DATABASE_URL): string {
  if (!base)
    throw new Error('DATABASE_URL no definido (¿ejecutaste `pnpm infra:up` y creaste .env?)');
  const url = new URL(base);
  url.pathname = `/${TEST_DB_NAME}`;
  return url.toString();
}

/** Crea la base de pruebas (si no existe) y aplica las migraciones versionadas reales. */
export default async function setup(): Promise<void> {
  const admin = new URL(process.env.DATABASE_URL!);
  admin.pathname = '/postgres';
  admin.search = '';
  const client = new pg.Client({ connectionString: admin.toString() });
  await client.connect();
  const exists = await client.query('SELECT 1 FROM pg_database WHERE datname = $1', [TEST_DB_NAME]);
  if (exists.rowCount === 0) await client.query(`CREATE DATABASE ${TEST_DB_NAME}`);
  await client.end();

  const prismaCli = fileURLToPath(
    new URL('../../../packages/database/node_modules/prisma/build/index.js', import.meta.url),
  );
  const databasePkg = fileURLToPath(new URL('../../../packages/database', import.meta.url));
  execFileSync(process.execPath, [prismaCli, 'migrate', 'deploy'], {
    cwd: databasePkg,
    env: { ...process.env, DATABASE_URL: testDatabaseUrl() },
    stdio: 'pipe',
  });
}
