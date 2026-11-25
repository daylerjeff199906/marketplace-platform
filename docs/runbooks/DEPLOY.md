# Runbook — Despliegue y rollback

> Estado: **procedimiento definido; no ejecutado contra un servidor real** (no hay dominio, servidor ni credenciales en este entorno). Las imágenes Docker y `compose.prod.yml` están escritos; consulte `docs/15_ESTADO_IMPLEMENTACION.md` para ver qué se construyó y probó realmente.

## Requisitos previos

- Servidor Linux con Docker Engine + plugin Compose; puertos 80/443 abiertos y DNS `A` para los 4 dominios (`STOREFRONT_DOMAIN`, `SELLER_DOMAIN`, `ADMIN_DOMAIN`, `API_DOMAIN`).
- Archivo `infra/.env.prod` (no versionado) con: `POSTGRES_*`, `REDIS_PASSWORD`, `TOKEN_ENCRYPTION_KEY` (32 bytes base64), dominios, `ACME_EMAIL`, SMTP real (`SMTP_HOST/PORT/USER/PASSWORD/FROM`), `PAYMENT_PROVIDER` y `FISCAL_PROVIDER` distintos de `fake` (si son `fake` la API **no arranca** y Compose falla al interpolar), `ADMIN_MFA=required` (por omisión en `compose.prod.yml`; con otro valor la API no arranca; ver `docs/runbooks/MFA.md`). En **modo vitrina** (`SALES_MODE=catalog`) usa `none` en ambos: no hay cobros ni facturación y no aparece el aviso «MODO PRUEBA» (ese aviso solo sale con proveedores `fake`). Con `SALES_MODE=online` en producción `none` no está permitido.
- **Primer despliegue:** la base arranca solo con el super administrador y las categorías iniciales (restaurando el respaldo inicial o con el job `bootstrap`); ver `docs/runbooks/ARRANQUE_INICIAL.md`.
- **No se puede vender en producción** hasta cumplir el checklist de `docs/12_DEPLOYMENT.md` (pagos reales habilitados, PSE/SUNAT, revisión legal/tributaria, MFA admin).

## Despliegue

```bash
# 1. Construir (etiqueta = SHA del commit)
export IMAGE_TAG=$(git rev-parse --short HEAD)
docker compose --env-file infra/.env.prod -f infra/compose.prod.yml build

# 2. Backup previo
./infra/scripts/backup.sh ./backups

# 3. Migraciones (UNA vez, nunca por réplica). Solo `prisma migrate deploy`: sin seeds ni `db push`.
docker compose --env-file infra/.env.prod -f infra/compose.prod.yml --profile release run --rm migrate

# 4. Levantar / actualizar servicios
docker compose --env-file infra/.env.prod -f infra/compose.prod.yml up -d

# 5. Humo (sin compras reales)
curl -fsS https://$API_DOMAIN/health/live    # 404 esperado: la API solo publica webhooks/oauth; usar health interno:
docker compose --env-file infra/.env.prod -f infra/compose.prod.yml exec api node -e "fetch('http://127.0.0.1:4410/health/ready').then(r=>r.text()).then(console.log)"
```

## Rollback

1. Revertir la aplicación: `IMAGE_TAG=<sha anterior> docker compose … up -d` (las migraciones siguen el patrón *expand/contract*; la versión anterior debe ser compatible con el esquema nuevo).
2. **No** ejecutar `prisma migrate reset`. Un rollback de base de datos solo con plan aprobado: restaurar el backup previo en una base nueva (`restore.sh`), validar y recién entonces cambiar `DATABASE_URL`.
3. Los eventos del outbox y las claves de idempotencia evitan reprocesar correos/pagos tras el rollback.

## Incidentes frecuentes

| Síntoma | Acción |
|---|---|
| `/health/ready` = 503 | `checks` indica `database` o `redis` caído; revisar contenedor y credenciales. |
| Correos no llegan | Revisar eventos con `attempts >= OUTBOX_MAX_ATTEMPTS`: `SELECT "eventType","lastError" FROM "OutboxEvent" WHERE "processedAt" IS NULL ORDER BY "createdAt";` |
| Usuario bloqueado | Se desbloquea solo a los 15 min o con restablecimiento de contraseña. |
