# ADR 0013 — Modo vitrina (pedido por WhatsApp) y alta de negocios por invitación

- **Estado:** aceptada
- **Fecha:** 2026-11-21

## Contexto
Para el lanzamiento el operador no quiere ventas en línea todavía: quiere crear cuentas de negocio él mismo (o enviar un enlace), que cada negocio configure su tienda, suba productos con precios y los publique, y que los compradores los vean de inmediato y pidan por WhatsApp. La compra en línea (carrito, checkout, pagos) debe poder activarse más adelante sin reescribir nada.

## Decisión
Cuatro interruptores de entorno, con **valores por defecto que conservan el comportamiento anterior**:

| Variable | Valores | Efecto |
|---|---|---|
| `SALES_MODE` | `catalog` \| `online` (def. `online`) | `catalog`: sin carrito ni checkout (el servidor responde 409 `SALES_DISABLED`); la tienda muestra «Pedir por WhatsApp»; los productos son visibles sin exigir stock. |
| `CATALOG_MODERATION` | `on` \| `off` (def. `on`) | `off`: lo que sube un negocio se publica de inmediato (la auditoría registra `autoPublished`). Un cambio de contenido sensible sigue pudiendo volver a revisión según `statusAfterContentChange`. |
| `SELLER_SIGNUP` | `open` \| `invite` (def. `open`) | `invite`: el registro público de negocios responde 403 `SIGNUP_CLOSED` (también con Google). |
| `PLATFORM_WHATSAPP` | dígitos con código de país | Número al que un negocio escribe para pedir acceso. |

**Alta por el administrador.** `POST /admin/merchants` crea el comercio ya `APPROVED` y su titular sin contraseña. El titular recibe un enlace de **un solo uso** (`ACCOUNT_SETUP`, 7 días, guardado como hash; copia cifrada en el outbox) que abre `/activar` en el panel del vendedor: define contraseña, acepta los términos, queda con el correo confirmado y entra a su panel. El administrador también ve el enlace una vez para compartirlo por WhatsApp, y puede generar uno nuevo (el anterior queda sin efecto). Si el correo ya tenía contraseña, solo se le asigna el negocio y se le avisa.

**WhatsApp.** Se guarda solo con dígitos y código de país (restricción `CHECK` en base de datos). El número público es el WhatsApp propio del negocio o, si no lo tiene, su teléfono de contacto normalizado. El mensaje de pedido lleva producto, variante, precio y enlace a la ficha.

**Correo.** `EMAIL_PROVIDER=smtp|resend`. Resend se usa por HTTP sin SDK. Ver `docs/runbooks/RESEND.md`.

## Consecuencias
- Reactivar ventas en línea = `SALES_MODE=online` (y, si se desea, `CATALOG_MODERATION=on`, `SELLER_SIGNUP=open`). No hay migración de datos de vuelta.
- Las invariantes de dinero, pedidos por comercio, pagos idempotentes y comprobantes **no cambian**: simplemente no se ejercen mientras `SALES_MODE=catalog`.
- En modo vitrina el panel del vendedor oculta pedidos, pagos, comisiones, facturación, inventario y datos fiscales; las rutas siguen existiendo y la API sigue autorizando cada acción.
- Un negocio sin verificación de identidad aparece como «vendedor nuevo»: en modo vitrina eso no impide publicar.
