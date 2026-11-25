---
description: Apaga los procesos locales del marketplace (API, worker, tienda, vendedor y admin) y deja la infraestructura
---

Apaga el entorno local del marketplace sin preguntar.

1. Para cada puerto propio (4410 API, 3410 tienda, 3411 vendedor, 3412 admin): `netstat -ano | grep :PUERTO | grep LISTENING`, y por cada PID `taskkill //F //PID <pid> //T`. Un `TaskStop` no mata los procesos hijos de `next dev`, por eso se hace por puerto.
2. Busca el worker (`tsx src/main.ts` de `apps/worker`) y termínalo también; si es una tarea en segundo plano de esta sesión, usa `TaskStop`.
3. **No** bajes `marketplace-postgres-1`, `-redis-1`, `-minio-1` ni `-mailpit-1` salvo que lo pida el argumento «todo» (entonces `pnpm infra:down`). Nunca toques contenedores de otros proyectos (brofit, medmind, fonoteca, soporte-admision, cnpp-otca).
4. Verifica que los cuatro puertos ya no estén en LISTENING y di qué quedó apagado.

$ARGUMENTS
