import { defineConfig } from 'prisma/config';

// Prisma 7: la URL de conexión se declara aquí (no en schema.prisma).
// En desarrollo, `dotenv-cli` inyecta el .env raíz; en despliegue la variable viene del entorno.
export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: { path: 'prisma/migrations' },
  datasource: {
    url: process.env.DATABASE_URL ?? 'postgresql://invalid:invalid@127.0.0.1:5432/invalid',
  },
});
