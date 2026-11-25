# ADR-0002 — Sesiones por cookie, audiencias separadas y CSRF

- **Estado:** aceptada (Fase 1)
- **Contexto:** `docs/01_ARCHITECTURE.md` pide cookies `HttpOnly`/`SameSite` con sesiones revocables, RBAC + contexto de comercio en servidor y protección CSRF coherente con la estrategia de sesión. Las tres apps comparten host (`localhost`/`127.0.0.1`) en desarrollo y las cookies **no distinguen puertos**.

## Decisión

1. **Sesión opaca en servidor.** Token aleatorio de 32 bytes; en BD solo se guarda su SHA-256 (`Session.tokenHash`). Se puede revocar (`revokedAt`), expira (`expiresAt`, 7 días; 8 h para admin) y se invalida al restablecer contraseña. No hay JWT: no existen datos de autorización dentro del token.
2. **Una cookie por audiencia**: `mp_sf` (tienda), `mp_seller`, `mp_admin`. Cada sesión nace con `audience`; una sesión de tienda no sirve en `/admin` ni `/seller` aunque el navegador envíe todas las cookies. La audiencia la fija la ruta (`/api/v1/admin/**`, `/api/v1/seller/**`) y, para el resto, la cabecera `X-Client-App`. Un usuario sin `platformRole` no puede abrir sesión `ADMIN` (respuesta idéntica a credenciales inválidas).
3. **Primer parte, sin CORS.** Cada app Next hace *rewrite* de `/api/v1/*` hacia la API: las cookies son del origen de la app y el navegador nunca llama a otro origen. Los Server Components reenvían la cookie a la API por red interna.
4. **CSRF en dos capas:** `SameSite=Lax` + `OriginGuard`: toda mutación que llegue con cookie de sesión debe traer un `Origin` (o `Referer`) de las tres apps; si no, 403.
5. **Contexto de comercio derivado, no declarado.** `Session.activeMerchantId` se establece solo tras comprobar una `MerchantMember` activa; `AccessGuard` vuelve a resolver el rol desde BD en cada petición. `merchantId`, `role`, `status` enviados por el cliente se descartan (los esquemas Zod eliminan claves desconocidas).
6. **Guard global fail-closed** (`AccessGuard`): sin `@Public()` se exige sesión; orden fijo origen → rate limit → autenticación → permisos de plataforma → contexto de comercio.
7. **Anti-enumeración y fuerza bruta:** registro y recuperación responden igual exista o no la cuenta; login con mensaje único, bloqueo por cuenta (5 fallos / 15 min) y rate limit por IP y por correo en Redis.

## Pendiente / riesgos

- **MFA para roles de plataforma** (docs/13): no implementado. Hasta entonces el login admin solo es adecuado para desarrollo/staging.
- Reautenticación para cambios sensibles y lista/revocación de sesiones desde `/cuenta/seguridad`.
- Detrás de proxy: configurar `TRUST_PROXY_HOPS` correctamente o `req.ip` (rate limit, auditoría) será el del proxy.
