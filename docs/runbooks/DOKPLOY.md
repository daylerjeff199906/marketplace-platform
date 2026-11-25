# Runbook — Despliegue en Dokploy (Traefik)

> Estado: **procedimiento definido; no ejecutado contra un servidor Dokploy real** (no hay dominio, servidor ni credenciales en este entorno). El stack es `infra/compose.dokploy.yml`; las imágenes son las mismas de `infra/docker/*.Dockerfile`.

Dokploy ya instala y opera **Traefik**: no se incluye Caddy ni nginx. El compose solo declara labels de Traefik y conecta los servicios públicos a la red externa `dokploy-network`.

## Requisitos

- Servidor con Dokploy instalado (Traefik escuchando en 80/443 y red `dokploy-network` creada).
- DNS `A` de los 4 dominios apuntando al servidor: `STOREFRONT_DOMAIN`, `SELLER_DOMAIN`, `ADMIN_DOMAIN`, `API_DOMAIN`.
- Un bucket S3 real ya creado (AWS S3 u otro compatible) y un proveedor de correo real (Resend o SMTP).
- Valores de `infra/.env.dokploy.example`: `POSTGRES_PASSWORD`, `REDIS_PASSWORD`, `TOKEN_ENCRYPTION_KEY` (32 bytes base64) y dominios.

## Alta del servicio

1. En Dokploy: **Create Service → Compose** y apunta el repositorio a este monorepo.
2. **Compose Path**: `./infra/compose.dokploy.yml`.
3. **Environment**: pega las claves de `infra/.env.dokploy.example` con sus valores reales.
4. **Domains**: deja la pestaña **vacía**. El enrutado se declara en el compose con labels de Traefik; si además añades dominios en la UI, Dokploy inyecta un segundo router con el mismo nombre y Traefik deja de enrutar.
5. **Deploy**. Dokploy construye las imágenes y las conecta a `dokploy-network`. Da unos segundos para que Let's Encrypt emita los certificados.

## Primer arranque (base nueva)

Ejecuta los jobs de release **una sola vez** (perfil `release`; no arrancan con `up`). Desde un checkout en el servidor con `infra/.env.dokploy`:

```bash
# Migraciones versionadas (prisma migrate deploy; nunca seeds ni db push)
pnpm dokploy:migrate

# Super administrador + categorías iniciales (idempotente)
BOOTSTRAP_ADMIN_EMAIL=admin@tudominio.com pnpm dokploy:bootstrap
```

Alternativa desde el panel de Dokploy: usa la terminal/ejecución de comandos del servicio para correr el equivalente:

```bash
docker compose --profile release run --rm migrate
docker compose --profile release run --rm bootstrap
```

Sin `BOOTSTRAP_ADMIN_PASSWORD` se genera una contraseña aleatoria y se imprime **una vez** en la terminal.

## Rutas públicas

| Dominio | Servicio | Notas |
|---|---|---|
| `STOREFRONT_DOMAIN` | `storefront:3000` | Tienda |
| `SELLER_DOMAIN` | `seller:3000` | Panel del vendedor |
| `ADMIN_DOMAIN` | `admin:3000` | Backoffice |
| `API_DOMAIN` | `api:4410` | Solo `/api/v1/webhooks/*` y `/api/v1/auth/google/*` |

Los frontends llaman a la API por la red interna (`http://api:4410`) mediante los rewrites de Next. La API no se publica entera.

## Actualizaciones y rollback

1. Cambia el código y vuelve a desplegar. Con `IMAGE_TAG=<sha>` puedes versionar las imágenes.
2. Las migraciones son **expand/contract**: aplica `pnpm dokploy:migrate` antes de cambiar el tráfico.
3. Rollback de app: redeploy con `IMAGE_TAG` anterior. **No** ejecutes `prisma migrate reset`.
4. Rollback de base de datos: solo restaurando el backup previo en una base nueva (`infra/scripts/restore.sh`), nunca sobre producción en caliente.

## Operación

- **Backups**: `infra/scripts/backup.sh ./backups` (programa una tarea periódica). Verifica la restauración.
- **Postgres/Redis**: quedan en la red interna del proyecto Compose, sin puertos publicados. Para producción seria, considera PostgreSQL gestionado con PITR.
- **Salud**: los contenedores tienen `HEALTHCHECK`; la API expone `/health/live` y `/health/ready` en la red interna.
- **Secretos**: solo en el panel de Dokploy o en `infra/.env.dokploy` (ignorado por Git). Nunca en `NEXT_PUBLIC_*`.
