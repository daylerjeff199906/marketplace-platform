# 12 — Despliegue, entornos, operaciones y CI/CD

**Propósito:** instruir al agente para generar una aplicación realmente desplegable. Este kit contiene `infra/compose.dev.yml` solo para bases/Redis/MinIO; los Dockerfiles/app y pipeline deben ser creados y probados en la implementación posterior.

## Ambientes

| Ambiente | Datos | Pasarelas / SUNAT | Acceso |
|---|---|---|---|
| LOCAL | seeds ficticias | adapters fake | localhost |
| STAGING | testers y data sintética | sandbox proveedor | subdominios restringidos |
| PRODUCTION | datos reales | solo cuentas habilitadas | HTTPS público/controlado |

En producción, configuraciones `PAYMENT_PROVIDER=fake`, `FISCAL_PROVIDER=fake` u `OIDC_PROVIDER=fake` deben provocar error de arranque. Los datos de seed nunca se ejecutan en producción.

## Preparar entorno local

1. Instalar Docker Engine/Desktop, Node LTS compatible y pnpm.
2. Copiar `.env.example` a `.env` y establecer credenciales únicamente de desarrollo.
3. `docker compose -f infra/compose.dev.yml up -d` para iniciar Postgres/Redis/MinIO; MinIO expuesto solo para desarrollo local. Verificar puertos libres.
4. Cuando el agente haya generado las apps: `pnpm install`, `pnpm db:migrate:dev`, `pnpm db:seed:dev`, `pnpm dev`.
5. Verificar `/health/live`, `/health/ready`, Swagger en ruta configurada, storefront, seller, admin, workers y pruebas. Ajustar los puertos a la configuración real.

## URL y puertos sugeridos de desarrollo

| Servicio | Puerto | Dominio |
|---|---|---|
| Storefront | 3000 | localhost:3000 |
| Seller | 3001 | localhost:3001 |
| Admin | 3002 | localhost:3002 |
| API | 4000 | localhost:4000 |
| PostgreSQL | 5432 | localhost (DEV) |
| Redis | 6379 | localhost (DEV) |
| MinIO API | 9000 | localhost (DEV) |
| MinIO Console | 9001 | localhost (DEV) |

## Despliegue recomendado

- `storefront`, `seller`, `admin`: Vercel (proyectos distintos, directorios `apps/*` del monorepo) o contenedores Next.js Node. Next.js soporta despliegue Node server/Docker, pero no usar `static export` cuando se requieran funciones dinámicas.
- `api` + `worker`: Docker en servidor VPS o plataforma de contenedores; diferentes procesos/servicios, mismo build/versión. Worker no expuesto a Internet.
- PostgreSQL: servicio gestionado o instancia privada con backups verificados; no abrir puerto público.
- Redis: privado con password/TLS donde corresponda, no exponer; no perder eventos críticos porque fuente de verdad es outbox Postgres.
- S3/MinIO: bucket privado para XML/CDR e imágenes sensibles, CDN solo contenido público; URLs firmadas para descarga.
- Reverse proxy: HTTPS/TLS automático, HSTS razonable, CORS explícito, rate-limit, logs y headers de seguridad.

## Entornos y secretos

- Generar `.env.example` por app con nombres, valores ficticios, comentario y validación de arranque; secretos nunca usar `NEXT_PUBLIC_`.
- `DATABASE_URL`, `REDIS_URL`, `S3_ENDPOINT`, `S3_ACCESS_KEY`, `S3_SECRET_KEY`, `SESSION_SECRET`, `MP_CLIENT_ID`, `MP_CLIENT_SECRET`, `MP_WEBHOOK_SECRET`, `OIDC_PROVIDER`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` (solo con `OIDC_PROVIDER=google`; URI de redirección autorizadas: `https://<tienda>/api/v1/auth/google/callback` y `https://<vendedor>/api/v1/auth/google/callback`), `FISCAL_PROVIDER_KEY`, `ENCRYPTION_KEY`.
- Credenciales OAuth por merchant cifradas y con control de acceso; usar KMS/secret manager o cifrado de columna con una clave fuera de BD.
- Versiones de imágenes Docker y runtime fijadas a un rango controlado/digest tras verificar compatibilidad; build reproducible.

## Dockerfiles que el agente debe generar

- Multi-stage `deps -> build -> runtime`, usuario no root, copiar solo artefactos necesarios.
- `api` compila TypeScript y arranca en modo production con `NODE_ENV=production`; `worker` compila de forma independiente.
- Next.js puede usar `output: 'standalone'` para contenedor, verificando soporte de monorepo/file tracing; no copiar el repo completo al runtime por comodidad.
- Exponer `HEALTHCHECK` o endpoints `/health/live` y `/health/ready`; nunca logs con secretos.
- Ejecutar migraciones mediante un job previo/release command, **no por cada réplica API en arranque**, para evitar carreras.

## Pipeline CI obligatorio

```text
Pull request:
  install frozen lockfile
  lint + format check
  typecheck
  unit tests
  integration tests con Postgres/Redis de prueba
  build 3 Next + API + Worker
  dependency/security scan

Main -> staging:
  build/push artifacts with commit SHA
  run migrations reviewed
  deploy staging
  smoke health, auth, catalog, seller isolation, fake payment only staging

Tag/release -> production:
  aprobación humana
  backup snapshot
  deploy migrations compatibles hacia delante
  rollout controlado API/worker/frontend
  smoke tests de salud y endpoints sin compras reales
  monitoreo y rollback según procedimiento
```

## Estrategia de migraciones y rollback

- Prefiere **expand/contract** para evitar despliegues no compatibles con frontends aún en caché.
- Crear índices grandes de manera segura y planificada; no hacer cambios destructivos de columnas en el mismo release.
- Si falla nueva versión, revertir app a anterior; rollback de DB solo mediante plan aprobado, no ejecutar `prisma migrate reset`.
- Asegurar que un rollback no reprocesa pagos ni facturas por IDs idempotentes.

## Backup y recuperación

- Postgres: backup diario + WAL/PITR si infraestructura permite; cifrado, retención, ubicación diferente, **restauración probada** periódicamente.
- S3 fiscal: versionado/bloqueo de borrado donde aplique, hash y backups.
- Objetivos iniciales propuestos para revisar con el negocio: RPO <= 24h / RTO <= 8h para piloto, luego mejorar tras medir. No prometer sin implementar.
- Runbook: pérdida DB, webhook caído, CPE rechazados, API saturada, token seller revocado, stock desincronizado.

## Checklist de salida a producción

- [ ] Todos los builds ejecutados con éxito; tests esenciales pasan.
- [ ] HTTPS, dominios y CORS correctos, secrets almacenados fuera del repo.
- [ ] Staff con MFA, audit, rate-limits, backups probados, health/alerts.
- [ ] PostgreSQL/Redis y storage privados.
- [ ] Pagos reales habilitados y cuentas de vendedores autorizadas; reembolso probado.
- [ ] Conciliación y webhooks verificados con entorno productivo.
- [ ] Emisión fiscal con autorización y proveedor real, prueba de documento válido.
- [ ] Políticas comerciales y tratamiento de datos publicados; validación contable/legal.
- [ ] Plan ante incidentes, soporte, contacto, rollback documentado.

## Referencia

Next.js oficial: https://nextjs.org/docs/app/getting-started/deploying
