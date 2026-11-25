# ADR-0001 — Monolito modular y versiones del stack

- **Estado:** aceptada (Fase 0)
- **Contexto:** `docs/01_ARCHITECTURE.md` fija un monolito modular NestJS, tres apps Next.js, PostgreSQL, Redis/BullMQ y almacenamiento S3. `MASTER_PROMPT.md` exige verificar versiones estables al momento de ejecutar (12-nov-2026) y no mezclar snippets de versiones distintas.

## Decisiones

| Pieza | Versión | Motivo |
|---|---|---|
| Node.js | 22.23 (LTS activa; `engines >=22.12`) | Requisito mínimo de Prisma 7 (`^20.19 \|\| ^22.12 \|\| >=24`). El Dockerfile fija la misma. |
| pnpm + Turborepo | 11.11 / 2.11 | Workspaces y caché de tareas. |
| NestJS | **12.5** (ESM) | Es la versión `latest`. Nest 12 es **ESM-only** (`"type": "module"`): todo import relativo del backend lleva extensión `.js`; los tests usan Vitest 4 / Vite 8 con `emitDecoratorMetadata` (plantilla oficial de `nest new`). |
| Next.js | **16.4.6**, React 19.3 | `latest`. App Router, Turbopack, `output: 'standalone'`. `params`/`searchParams`/`cookies()` son asíncronos. |
| Prisma | **7.10.1** con `@prisma/adapter-pg` | El tag `latest` de npm apunta a `8.0.0-rc.*` (release candidate, no estable); se fija la última estable 7.x. Prisma 7 exige `prisma.config.ts` y un *driver adapter*; el cliente se genera en `src/generated` con `moduleFormat = esm`. |
| TypeScript | **~6.0.3** | Versión de la plantilla oficial de Nest 12. TS 7.x (port nativo) existe como `latest` pero no se adopta hasta verificar el ecosistema (Nest CLI, Next type plugin). |
| Tailwind | 4.3 (`@theme` con tokens del design system) | Tokens CSS en `packages/ui/src/styles.css`. |
| Lint / formato | oxlint + Prettier | Un solo `.oxlintrc.json` raíz para API, worker y apps (la plantilla Nest 12 también usa oxlint; `next lint` ya no existe en Next 16). |
| Validación | Zod 4 (`packages/validators`) | Los mismos esquemas validan en API (pipe) y se documentan en OpenAPI vía `z.toJSONSchema`. |
| Hash de contraseñas | argon2id (`@node-rs/argon2`, binarios precompilados) | Sin node-gyp en Windows/Alpine. |

## Consecuencias

- Los paquetes consumidos por Node (`contracts`, `validators`, `core`, `database`) se **compilan a `dist/`** (ESM). `ui` y `api-client` se exportan como fuente TS y los transpila Next (`transpilePackages`).
- Fijar Prisma a 7.10.1 evita migrar a 8.x antes de que sea estable. Revisar al salir 8.0 final.
- No hay `eslint-config` ni `tsconfig` con configuraciones duplicadas: `packages/tsconfig` provee `base`, `nest` y `nextjs`.

## Desviaciones respecto a `docs/11_MONOREPO.md`

- Se añadió `packages/core` (entorno validado, `SecretBox` AES-GCM, logger JSON) y se omitió `packages/eslint-config` (reemplazado por el `.oxlintrc.json` raíz).
- El cliente de `packages/api-client` está escrito a mano sobre los contratos; **la generación desde OpenAPI queda pendiente** (ver `docs/15_ESTADO_IMPLEMENTACION.md`).
