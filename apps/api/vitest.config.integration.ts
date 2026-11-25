import { defineConfig } from 'vitest/config';

// Pruebas de integración contra PostgreSQL y Redis REALES (docker compose dev).
// globalSetup crea la base `marketplace_test` y aplica las migraciones versionadas.
export default defineConfig({
  resolve: { tsconfigPaths: true },
  test: {
    globals: true,
    root: './',
    include: ['test/**/*.int-spec.ts'],
    globalSetup: ['./test/global-setup.ts'],
    fileParallelism: false,
    testTimeout: 30_000,
    hookTimeout: 60_000,
  },
});
