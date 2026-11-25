# Runbook — Backups y restauración

> Estado: scripts escritos (`infra/scripts/backup.sh`, `restore.sh`); **no probados contra un entorno de producción**. Objetivos propuestos para validar con el negocio: RPO ≤ 24 h / RTO ≤ 8 h (piloto). No se prometen hasta medirlos.

## Backup

```bash
./infra/scripts/backup.sh ./backups   # pg_dump -Fc + verificación con pg_restore --list + SHA-256
```

- Programar diario (cron) y **copiar fuera del servidor**, cifrado, en otra ubicación. Retención local por defecto: 14 días.
- Recomendado en producción real: PostgreSQL gestionado con PITR/WAL; este script es la red de seguridad lógica.
- El bucket S3 de documentos fiscales (Fase 5) requiere versionado y bloqueo de borrado (pendiente).

## Restauración de prueba (hacer periódicamente)

```bash
./infra/scripts/restore.sh backups/marketplace-<fecha>.dump marketplace_restore
docker compose --env-file infra/.env.prod -f infra/compose.prod.yml exec postgres \
  psql -U "$POSTGRES_USER" -d marketplace_restore -c 'SELECT count(*) FROM "Merchant";'
```

El script restaura en una base **nueva** y no toca la base en uso. Registrar fecha, duración y resultado de cada prueba.

## Recuperación ante pérdida total de la base

1. Aprovisionar PostgreSQL vacío y restaurar el último dump válido con `restore.sh`.
2. Cambiar `DATABASE_URL` hacia la base restaurada, ejecutar `migrate` (aplicará solo migraciones pendientes) y levantar `api`/`worker`.
3. Reconciliar: los eventos de outbox posteriores al backup se pierden; revisar notificaciones y, en fases futuras, pagos/comprobantes contra los proveedores.
