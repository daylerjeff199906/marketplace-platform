# ADR 0015 — Verificación en dos pasos (TOTP) del backoffice

- **Estado:** aceptada (22-nov-2026)
- **Contexto:** `docs/13` y el estado de implementación bloqueaban exponer el backoffice a internet sin MFA. Quien administra comercios, reembolsos, comprobantes y verificaciones concentra el mayor riesgo de la plataforma; la contraseña sola no basta.

## Decisión

1. **TOTP estándar** (RFC 6238: SHA-1, 6 dígitos, 30 s, ventana ±1) implementado con `node:crypto` en `packages/core/src/totp.ts`, **sin dependencias nuevas**. Verificado contra los vectores de la RFC 4226/6238. Compatible con Google Authenticator, Microsoft Authenticator, Authy y gestores de contraseñas.
2. **La sesión tiene estado MFA** (`Session.mfaVerifiedAt`): el ingreso con contraseña abre una sesión **pendiente**. `AuthContext.mfaState` es `ok`, `challenge` (hay factor confirmado y falta el código) o `enroll` (la política exige MFA y aún no se configuró). El `AccessGuard` bloquea toda ruta con `403 MFA_REQUIRED` / `MFA_ENROLLMENT_REQUIRED`, salvo las marcadas `@AllowMfaPending()` (`/me`, `logout` y `/auth/mfa/*`). Fail-closed: una ruta nueva queda protegida por omisión.
3. **Política** `ADMIN_MFA=optional|required`. `required` obliga a configurarlo antes de operar y no permite desactivarlo; en **producción la API no arranca** si no es `required` (igual que los proveedores `fake`). `optional` (desarrollo) protege a quien lo active.
4. **Secreto cifrado** en reposo (AES-GCM, `SecretBox`); el factor solo cuenta tras confirmarse con un primer código (`confirmedAt`).
5. **Un código vale una sola vez**: `lastStep` se actualiza con un `UPDATE … WHERE lastStep < step` atómico (dos peticiones con el mismo código: solo una pasa).
6. **Códigos de recuperación**: 10 de un solo uso, solo se guarda su hash SHA-256, se muestran una vez, se regeneran en bloque (pidiendo un código vigente). Un trigger impide modificar uno ya usado.
7. **Fuerza bruta**: 8 intentos por **cuenta** cada 15 min (no por IP) además del límite por IP; la sesión pendiente caduca a los 15 min.
8. **Activar el factor cierra las demás sesiones** de la cuenta; desactivarlo (solo con política `optional`) exige contraseña + código y también las cierra.
9. **Restablecer la contraseña no salta el MFA** (el factor es independiente). Dispositivo perdido sin códigos → restablecimiento **operativo** (`pnpm --filter @marketplace/api mfa:reset <correo>`), que borra el factor, cierra las sesiones y deja auditoría sin actor.
10. Auditoría: `auth.mfa_setup_started|setup_failed|enabled|verified|failed|recovery_used|recovery_regenerated|disabled|reset_by_operator` (nunca el secreto ni los códigos).

## Alcance y límites

- Solo el **backoffice** (audiencia ADMIN). Vendedores y compradores quedan para una fase posterior (la infraestructura —`UserMfa`, servicio, códigos— ya es genérica).
- **Sin QR**: el enrolamiento muestra el secreto en base32 (y un enlace `otpauth://` que abre la app en el teléfono). Generar un QR requiere una dependencia nueva; se puede añadir con aprobación.
- **Reautenticación en acciones sensibles** (reembolsos, verificar RUC, suspender): sigue pendiente; hoy toda acción exige una sesión con MFA superado, pero no se vuelve a pedir el código por acción.
- Los **códigos de recuperación y el restablecimiento operativo** son el único camino si se pierde el dispositivo: documentado en `docs/runbooks/MFA.md`.

## Consecuencias

- Una migración (`20261204000000_admin_mfa`): `Session.mfaVerifiedAt`, `UserMfa`, `UserRecoveryCode`.
- `MeDto.mfaState` y errores `MFA_REQUIRED`, `MFA_ENROLLMENT_REQUIRED`, `INVALID_MFA_CODE` en contratos.
- Pantalla `/verificacion` (desafío o enrolamiento) y `/security` (estado, regenerar códigos, desactivar) en el admin.
