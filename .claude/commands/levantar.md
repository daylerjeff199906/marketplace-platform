---
description: Levanta todo el entorno local del marketplace (infra, API, worker, tienda, vendedor y admin) y da las URLs
---

Levanta el marketplace en local para probarlo. Hazlo sin preguntar, en este orden, y al final di qué quedó arriba y las direcciones. No escribas contraseñas en el chat.

Raíz del proyecto: `D:\FREELANCE\marketplace` (puertos propios: tienda 3410, vendedor 3411, admin 3412, API 4410, Postgres 5442, Redis 6390, MinIO 9100, Mailpit 1125/8125; no tocar contenedores de otros proyectos).

1. **Infraestructura** (`marketplace-postgres-1`, `-redis-1`, `-minio-1`, `-mailpit-1`): si `docker ps` no los muestra, `pnpm infra:up`. Espera a que Postgres esté healthy.
2. **Puertos libres**: si alguno de 4410, 3410, 3411 o 3412 ya está en LISTENING, mira si responde bien; si es un proceso viejo o zombi, libéralo con `netstat -ano | grep :PUERTO` + `taskkill //F //PID <pid> //T`. Si ya funciona, no lo reinicies.
3. **Migraciones**: `cd packages/database && npx dotenv -e ../../.env -- prisma migrate deploy` (si hay pendientes, luego `pnpm --filter @marketplace/database build`). Nunca `migrate reset` ni `db push`.
4. **Compilar la API** si hay cambios nuevos: `cd apps/api && npx tsc -p tsconfig.json` (los paquetes `core`, `contracts`, `validators` y `database` se compilan con `pnpm --filter <paquete> build` si cambiaron).
5. **Arrancar cada proceso en segundo plano** (`run_in_background: true`):
   - API: `cd apps/api && npx dotenv -e ../../.env -- node dist/main.js`
   - Worker: `cd apps/worker && npx dotenv -e ../../.env -- tsx src/main.ts`
   - Admin: `cd apps/admin && API_INTERNAL_URL=http://127.0.0.1:4410 npx next dev -p 3412`
   - Vendedor: `cd apps/seller && API_INTERNAL_URL=http://127.0.0.1:4410 npx next dev -p 3411`
   - Tienda: `cd apps/storefront && NEXT_PUBLIC_SELLER_URL=http://127.0.0.1:3411 API_INTERNAL_URL=http://127.0.0.1:4410 npx next dev -p 3410`

   Arranca las tres apps Next **una por una**: espera a que responda 200 (`curl`) antes de lanzar la siguiente (juntas pueden dar un panic de Turbopack; si pasa, reinicia solo la afectada y borra su `.next`). Dentro de `apps/*` no existe `dotenv`, por eso las variables van en línea.
6. **Verificar**: `curl http://127.0.0.1:4410/health/ready` debe dar `database`, `redis` y `storage` en `up`; `curl -o /dev/null -w "%{http_code}"` en `http://127.0.0.1:3410/`, `:3411/ingresar` y `:3412/ingresar` debe dar 200; revisa que el worker imprima «worker iniciado».
7. **Si se pide Docker** (`/levantar docker`): `pnpm stack:up` con reintentos (la red de Docker Desktop falla a veces con `error (23)`; hay caché). Si tras 3 intentos sigue fallando, avisa y usa el modo de procesos de arriba.

Cierra con una tabla: servicio → dirección → estado.

- Tienda <http://127.0.0.1:3410> · Vendedor <http://127.0.0.1:3411/ingresar> · Admin <http://127.0.0.1:3412/ingresar> · API <http://127.0.0.1:4410> · Correos de prueba (Mailpit) <http://127.0.0.1:8125>
- Cuentas de prueba del seed (la clave está en `.env`/seed, no la repitas): `admin@example.test`, `vendedor1@example.test`, `comprador@example.test`.
- Recuerda que son procesos de desarrollo: se detienen al cerrar la sesión (`/apagar` los baja).

$ARGUMENTS
