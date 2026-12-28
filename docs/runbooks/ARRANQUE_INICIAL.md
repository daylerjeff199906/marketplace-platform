# Runbook — Base inicial de producción

> Nota: la marca pasó de «sumatia» a **AquíYa** (antes «dondeki.») después de generar el respaldo inicial. El respaldo y su correo de administración (`admin@sumatia.pe`) conservan el nombre anterior: si el dominio de correo cambia, regenerar el respaldo (`db:bootstrap` con otro `BOOTSTRAP_ADMIN_EMAIL`) antes del primer despliegue.

La primera vez que se levanta producción, la base debe tener **solo** la cuenta de super administración y la taxonomía
de categorías. Ningún negocio, producto ni usuario de prueba (el seed de desarrollo se niega a correr en producción).

Hay dos caminos equivalentes; elegir **uno**.

## Opción A — Restaurar el respaldo inicial

Generado con `packages/database/src/bootstrap.ts` sobre una base recién migrada (PostgreSQL 17):

- `backups/sumatia-inicial-AAAAMMDD.dump` (formato custom de `pg_dump`, recomendado) y `.sql` (texto plano).
- Contiene el esquema completo, las 21 migraciones registradas en `_prisma_migrations`, los triggers de solo-anexado,
  1 usuario `SUPER_ADMIN`, 56 categorías (11 principales) y 1 registro de auditoría del arranque.
- Se generó con `--no-owner --no-privileges`: los objetos quedan a nombre del usuario que restaura.
- `backups/` está en `.gitignore`: los respaldos y la credencial inicial **nunca** van al repositorio.

```bash
# La base de producción debe existir y estar VACÍA (no ejecutar `migrate` antes: el respaldo ya trae el esquema).
docker compose --env-file infra/.env.prod -f infra/compose.prod.yml up -d postgres
docker compose --env-file infra/.env.prod -f infra/compose.prod.yml cp backups/sumatia-inicial-AAAAMMDD.dump postgres:/tmp/inicial.dump
docker compose --env-file infra/.env.prod -f infra/compose.prod.yml exec postgres \
  sh -c 'pg_restore -U "$POSTGRES_USER" -d "$POSTGRES_DB" --no-owner --no-privileges --exit-on-error /tmp/inicial.dump && rm /tmp/inicial.dump'
# Debe responder «Database schema is up to date!» (o aplicar solo migraciones posteriores al respaldo).
docker compose --env-file infra/.env.prod -f infra/compose.prod.yml --profile release run --rm migrate
```

La contraseña inicial está en `backups/sumatia-admin-credenciales.txt` (solo en la máquina donde se generó el respaldo).

## Opción B — Ejecutar el arranque directamente en el servidor

```bash
docker compose --env-file infra/.env.prod -f infra/compose.prod.yml --profile release run --rm migrate
BOOTSTRAP_ADMIN_EMAIL=admin@sumatia.pe \
  docker compose --env-file infra/.env.prod -f infra/compose.prod.yml --profile release run --rm bootstrap
```

Sin `BOOTSTRAP_ADMIN_PASSWORD` genera una contraseña aleatoria y la imprime **una vez**. Es idempotente: si el correo
ya existe no lo toca, y las categorías se crean por slug sin sobrescribir lo editado desde el panel.

## Después del primer ingreso

1. Entrar a `https://<ADMIN_DOMAIN>/ingresar` con `admin@sumatia.pe`. Con `ADMIN_MFA=required` se pide configurar la
   verificación en dos pasos: guardar los códigos de recuperación.
2. Cambiar la contraseña con «Olvidé mi contraseña» (requiere el correo configurado, ver `RESEND.md`).
3. Borrar `backups/sumatia-admin-credenciales.txt` de la máquina local.
4. Ajustar categorías en **Catálogo → Categorías** y crear los negocios desde **Negocios**.
