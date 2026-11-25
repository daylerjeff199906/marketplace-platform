# Runbook — Verificación en dos pasos del backoffice

> Ver `docs/decisions/0015-mfa-del-backoffice.md` para el diseño.

## Configuración

| Variable | Valor | Efecto |
|---|---|---|
| `ADMIN_MFA=required` | **obligatorio en producción** (la API no arranca con otro valor) | Ningún administrador opera sin MFA; al primer ingreso solo puede configurarlo. No se puede desactivar. |
| `ADMIN_MFA=optional` | desarrollo | Quien lo activa desde **Seguridad** queda protegido; el resto entra solo con contraseña. |

`compose.prod.yml` fija `required` por omisión.

## Alta de una persona del personal

1. El super administrador crea la cuenta con su rol de plataforma (ver `docs/runbooks/DEPLOY.md`).
2. La persona ingresa al admin con su contraseña → la pantalla **Protege tu cuenta** le pide configurar la app autenticadora.
3. Agrega la cuenta con **clave manual** (el secreto aparece en pantalla; en el teléfono también sirve el enlace «ábrelo directamente»), escribe el primer código y **guarda los 10 códigos de recuperación** (se muestran una sola vez).
4. A partir de ahí cada ingreso pide un código de 6 dígitos.

## Casos frecuentes

| Situación | Qué hacer |
|---|---|
| «El código no es correcto» siempre | Revisar la hora del teléfono (debe estar en automático). El código vale una sola vez: esperar al siguiente (30 s). |
| «Demasiados intentos» | Esperar 15 minutos (el límite es por cuenta). |
| Perdió el teléfono, **tiene** códigos de recuperación | En la pantalla de verificación: «Usar un código de recuperación». Después, en **Seguridad**, generar códigos nuevos (y volver a configurar el dispositivo). |
| Perdió el teléfono y **no** tiene códigos | Restablecimiento operativo (abajo). |
| Quedan pocos códigos | **Seguridad → Generar nuevos** (pide un código vigente; invalida los anteriores). |

## Restablecimiento operativo (dispositivo y códigos perdidos)

Solo infraestructura, con acceso al servidor. **Verificar la identidad de la persona por un canal independiente antes de ejecutarlo.**

```bash
docker compose --env-file infra/.env.prod -f infra/compose.prod.yml exec api \
  node dist/scripts/reset-mfa.js persona@empresa.pe
```

Borra el factor y los códigos, cierra todas sus sesiones y registra `auth.mfa_reset_by_operator` en la auditoría. La persona vuelve a configurar MFA en su próximo ingreso (con `required`, es obligatorio).

## Verificación periódica

- Auditoría → filtrar acción `auth.mfa_` y revisar `auth.mfa_failed` repetidos o `auth.mfa_reset_by_operator` inesperados.
- Confirmar que `ADMIN_MFA=required` en producción: `GET /auth/mfa` desde una sesión admin devuelve `required: true`.
