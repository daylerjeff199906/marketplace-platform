# 11 — Estructura del monorepo y decisiones de stack

## Árbol objetivo (que el agente debe CREAR)

```text
marketplace/
├─ apps/
│  ├─ storefront/                # Next.js App Router
│  ├─ seller/                    # Next.js seller dashboard
│  ├─ admin/                     # Next.js admin dashboard
│  ├─ api/                       # NestJS REST, auth, domain modules
│  │  └─ src/
│  │     ├─ modules/
│  │     │  ├─ identity/
│  │     │  ├─ access/
│  │     │  ├─ merchants/
│  │     │  ├─ catalog/
│  │     │  ├─ listings/
│  │     │  ├─ inventory/
│  │     │  ├─ carts/
│  │     │  ├─ checkout/
│  │     │  ├─ orders/
│  │     │  ├─ payments/
│  │     │  ├─ commissions/
│  │     │  ├─ settlements/
│  │     │  ├─ billing/
│  │     │  ├─ shipping/
│  │     │  ├─ notifications/
│  │     │  └─ audit/
│  │     ├─ shared/
│  │     └─ main.ts
│  └─ worker/                    # NestJS/TS BullMQ worker
├─ packages/
│  ├─ database/                  # Prisma schema, migrations, seed
│  ├─ contracts/                 # DTOs contractuales y tipos puros
│  ├─ api-client/                # generated OpenAPI TS client
│  ├─ ui/                        # UI compartida + CSS tokens
│  ├─ validators/                # Schemas y utilitarios
│  ├─ eslint-config/
│  └─ tsconfig/
├─ infra/
│  ├─ compose.dev.yml
│  ├─ compose.prod.yml           # generar en fase DevOps
│  ├─ docker/
│  │  ├─ api.Dockerfile
│  │  ├─ worker.Dockerfile
│  │  └─ frontend.Dockerfile
│  ├─ nginx/ or caddy/
│  └─ scripts/
│     ├─ backup.sh
│     └─ restore.sh
├─ .github/workflows/ci.yml
├─ docs/
│  └─ decisions/
├─ pnpm-workspace.yaml
├─ turbo.json
├─ package.json
├─ .env.example
├─ README.md
├─ AGENTS.md
└─ MASTER_PROMPT.md
```

El árbol es la **estructura objetivo**, no el contenido ya generado por este kit de prompts.

## Recomendaciones técnicas

- Node.js LTS compatible con la versión elegida de Next/Nest/Prisma en momento de scaffolding (preferencia Node 24 LTS si docs oficiales lo admiten).
- `pnpm`, Turborepo, TypeScript strict, Next.js App Router, NestJS, Tailwind CSS actual, React Hook Form + Zod, TanStack Query donde aporte, Prisma + PostgreSQL, Redis + BullMQ.
- Autenticación primera parte propia o librería auditada; no construir criptografía propia. `argon2id` para passwords cuando corresponda y mitigación brute force.
- React Server Components para catálogo público según convenga; rutas admin/seller protegidas, SSR/CSR apropiado para tablas.
- `packages/ui` debe centralizar tokens, controles y estilos; no copiar CSS al azar entre aplicaciones.

## Naming

- Package names: `@marketplace/api`, `@marketplace/storefront`, `@marketplace/seller`, `@marketplace/admin`, `@marketplace/database`, `@marketplace/ui`.
- Código y migraciones en inglés; UI, mensajes y docs en español.
- Módulos NestJS tienen `domain/`, `application/`, `infrastructure/`, `presentation/` solo cuando resulte útil; no crear miles de interfaces sin negocio.

## Scripts que deben existir tras scaffolding

```bash
pnpm install
pnpm dev
pnpm --filter @marketplace/api dev
pnpm --filter @marketplace/admin dev
pnpm --filter @marketplace/seller dev
pnpm --filter @marketplace/storefront dev
pnpm lint
pnpm typecheck
pnpm test
pnpm build
pnpm db:migrate:dev
pnpm db:migrate:deploy
pnpm db:seed:dev
```

`pnpm db:migrate:deploy` en producción **NO** incluye seeds. El agente debe crear scripts reales para esos comandos o ajustar documentación y scripts a nombres finales.

## Semillas DEV

- `admin@example.test` con contraseña de entorno de desarrollo **no fija en repo**; seed solicita/lee `DEV_SEED_PASSWORD` y falla si se usa en NODE_ENV=production.
- Merchant PLATFORM y dos terceros; categorías (tecnología, moda, hogar), variantes/listings, imágenes placeholder locales o assets permitidos, inventarios de prueba.
- No usar datos reales de vendedores ni simulaciones que parezcan producción.
