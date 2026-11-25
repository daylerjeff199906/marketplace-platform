#!/usr/bin/env bash
# Restaura un backup en una base NUEVA (por defecto marketplace_restore) para verificar o recuperar.
# NO sobrescribe la base en uso. Para sustituir producción siga docs/runbooks/BACKUP_RESTORE.md.
#   ./infra/scripts/restore.sh backups/marketplace-XXXX.dump [nombre_base_destino]
set -euo pipefail

FILE="${1:?Indica el archivo .dump}"
TARGET="${2:-marketplace_restore}"
COMPOSE="docker compose --env-file infra/.env.prod -f infra/compose.prod.yml"

[ -f "$FILE.sha256" ] && sha256sum -c "$FILE.sha256"

$COMPOSE exec -T postgres sh -c "dropdb -U \"\$POSTGRES_USER\" --if-exists $TARGET && createdb -U \"\$POSTGRES_USER\" $TARGET"
$COMPOSE exec -T postgres sh -c "pg_restore -U \"\$POSTGRES_USER\" -d $TARGET --no-owner --exit-on-error" < "$FILE"
echo "Restaurado en la base '$TARGET'. Verifica conteos antes de cualquier cambio de DATABASE_URL."
