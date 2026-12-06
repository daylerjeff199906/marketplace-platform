# Runbook — Enviar correos con Resend

> Estado: implementado y **probado con entrega real** (2026-11-24): «Confirmar correo» y «Recuperar contraseña» llegaron a un buzón real con remitente de dominio verificado y sus enlaces funcionaron. En desarrollo se puede volver a **Mailpit** con `EMAIL_PROVIDER=smtp`. **No hay que tocar código**: solo variables de entorno.

## Qué correos salen
| Correo | Cuándo | Enlace que lleva |
|---|---|---|
| Activar mi cuenta (negocio) | El administrador crea un negocio o reenvía el enlace | `SELLER_URL/activar?token=…` (un solo uso, vence en 7 días) |
| Te asignamos un negocio | El administrador asigna un negocio a quien ya tiene cuenta | `SELLER_URL/ingresar` |
| Confirmar correo | Registro de comprador o de vendedor | `…/verificar-correo?token=…` en la app de quien se registró |
| Recuperar contraseña | «Olvidé mi contraseña» | `…/restablecer?token=…` en la app de la **misma audiencia** (tienda, vendedor o admin) |
| Avisos de pedidos, devoluciones, identidad, etc. | Eventos del sistema (outbox + worker) | Según el aviso |

Cada enlace apunta al ingreso correcto: comprador → `STOREFRONT_URL`, negocio → `SELLER_URL`, super administrador → `ADMIN_URL`.

## Qué necesito tener a mano
- Una cuenta en <https://resend.com> (el plan gratuito basta para empezar).
- Un **dominio propio** desde el que enviarás (p. ej. `tumarca.pe`). Sin dominio verificado, Resend solo permite enviar al correo del dueño de la cuenta (útil para una prueba, no para producción).
- Acceso al DNS de ese dominio.

## 1. Verificar el dominio
1. En Resend: **Domains → Add Domain** y escribe tu dominio (mejor un subdominio, p. ej. `mail.tumarca.pe`).
2. Resend muestra registros DNS (SPF, DKIM y opcionalmente DMARC). Créalos en el panel de tu DNS.
3. Pulsa **Verify**. Puede tardar de minutos a horas.

## 2. Crear la API key
**API Keys → Create API Key**, permiso **Sending access**, limitada a tu dominio. Cópiala (empieza con `re_`); solo se muestra una vez.

## 3. Configurar el servidor (nunca en git)
En el `.env` del servidor (o en el gestor de secretos):

```env
EMAIL_PROVIDER=resend
RESEND_API_KEY=re_xxxxxxxxxxxxxxxx
# Remitente de tu dominio verificado en Resend (nombre visible opcional; por omisión APP_NAME):
RESEND_FROM_EMAIL=no-reply@mail.tumarca.pe
RESEND_FROM_NAME=dondeki
```

> Sin `RESEND_FROM_EMAIL` se usa `SMTP_FROM` como remitente. Los enlaces de los correos salen de `STOREFRONT_URL`, `SELLER_URL` y `ADMIN_URL`: en producción deben ser las direcciones públicas con `https`.

## 4. Reiniciar el worker
Los correos los envía el **worker** (no la API):

```powershell
docker compose --env-file .env -f infra/compose.local.yml up -d worker
```

## 5. Probar
1. En el panel de administración: **Comercios → Crear negocio** con un correo tuyo.
2. Debe llegar «Activa tu cuenta de …» (revisa también spam). En Resend → **Emails** verás el envío y su estado.
3. Abre el enlace, crea la contraseña y comprueba que entras al panel del negocio.
4. En `/olvide-clave` de cada app (tienda, vendedor, admin) pide recuperar la contraseña y verifica que el enlace abre `/restablecer` de la app correcta.

## Si algo falla
- **El worker no arranca con `RESEND_API_KEY es obligatorio`**: falta la variable.
- **El worker registra `Resend respondió 403` (o 422)**: el dominio del remitente no está verificado o la key no tiene permiso de envío. Revisa los logs con `docker compose --env-file .env -f infra/compose.local.yml logs worker`.
- **Llega a spam**: completa SPF, DKIM y DMARC; usa un subdominio dedicado.
- Los correos con error se reintentan con espera creciente; los pendientes no se pierden (outbox). Tras corregir la configuración se envían solos.

## Seguridad
- La API key vive solo en el entorno del worker; no se registra en logs ni se guarda en la base de datos.
- Los enlaces de activación y de recuperación se guardan **solo como hash** y se pueden usar una vez; en el outbox el token viaja cifrado (`TOKEN_ENCRYPTION_KEY`).
