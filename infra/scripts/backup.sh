#!/usr/bin/env bash
# Backup lógico de PostgreSQL (formato custom, comprimido). Ejecutar desde la raíz del repo en el servidor.
#   ./infra/scripts/backup.sh [directorio_destino]
# Programar con cron (diario) y copiar los archivos FUERA del servidor (otra ubicación, cifrado).
# Un backup sin restauración probada no es un backup: ver docs/runbooks/BACKUP_RESTORE.md.
set -euo pipefail

COMPOSE="docker compose --env-file infra/.env.prod -f infra/compose.prod.yml"
DEST="${1:-./backups}"
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
mkdir -p "$DEST"

FILE="$DEST/marketplace-$STAMP.dump"
$COMPOSE exec -T postgres sh -c 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Fc --no-owner' > "$FILE"

# Verifica que el archivo sea legible (lista el contenido sin restaurar).
$COMPOSE exec -T postgres pg_restore --list < "$FILE" > /dev/null
sha256sum "$FILE" > "$FILE.sha256"
echo "Backup OK: $FILE ($(du -h "$FILE" | cut -f1))"

# Retención local: 14 días (ajustar a la política definida con el negocio).
find "$DEST" -name 'marketplace-*.dump*' -mtime +14 -delete
