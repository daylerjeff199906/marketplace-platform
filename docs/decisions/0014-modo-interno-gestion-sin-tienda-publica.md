# ADR 0014 — Modo interno: gestión del negocio sin tienda pública

- Estado: aceptado (22-nov-2026). La sincronización con una app de escritorio queda como fase posterior (ver «Camino al escritorio»).
- Relacionado: ADR 0013 (modo vitrina), invariantes 1, 2, 3, 5, 11 de `AGENTS.md`.

## Contexto
Hay negocios que no quieren una web pública, pero sí llevar su operación: inventario, clientes, proveedores, compras y ventas.
Hoy un negocio aprobado es siempre visible (tienda, catálogo, búsqueda). Además, el sistema solo conoce ventas que pasan por el
checkout (pago, comisión, comprobante fiscal), que no aplican a una venta de mostrador.

## Decisión
1. **`Merchant.publicStoreEnabled`** (por defecto `true`). Con `false` el negocio no aparece en ninguna superficie pública
   (lista de tiendas, ficha de tienda, logo, catálogo, búsqueda, facetas, ficha de producto, imágenes, envío, consultas, carrito).
   La regla vive en **un solo lugar**: la CTE `visibleListingsCte` (listados y ofertas) más los puntos de entrada por slug/ID.
   Lo decide el propio negocio en «Mi tienda»; el administrador puede verlo.
2. **Módulos internos**, siempre por comercio (`merchantId` del contexto, nunca del cliente):
   - **Clientes** (hecho).
   - **Proveedores**: libreta con archivado (no se borra).
   - **Compras**: documento que **recibe stock** (movimiento `RECEIPT`, `sourceType='PURCHASE'`) con costo unitario. Se corrige
     **anulando** (movimiento compensatorio), nunca borrando (invariante 11).
   - **Ventas internas** (`Sale`): venta de mostrador/WhatsApp registrada por el negocio. **No es un `SellerOrder`**: no hay
     checkout, pago, comisión ni comprobante fiscal de la plataforma (invariantes 3, 5, 8, 9 siguen intactas para las ventas en
     línea). Descuenta stock con movimiento `SALE` (`sourceType='SALE'`), guarda el medio de pago solo como etiqueta
     (efectivo, Yape, Plin, transferencia, tarjeta, otro) y congela precios y nombres (snapshots, importes en céntimos).
     Se corrige anulando (el stock vuelve con un movimiento `RETURN`).
3. **Todo lo que mueve stock es un documento con `idempotencyKey`** por comercio y movimientos inmutables.

## Camino al escritorio (.exe) — por qué esta forma
Para una app de escritorio local con respaldo y sincronización en la nube, los datos se dividen en dos clases:
- **Eventos operativos** (compras, ventas, movimientos): inmutables, con `idempotencyKey`. Se sincronizan **reenviándolos**; el
  servidor deduplica. El stock **no se sincroniza como número**, se reconstruye de los eventos (se evitan los conflictos).
- **Datos maestros** (clientes, proveedores, productos): se archivan, no se borran; llevan `updatedAt`. Conflicto = gana el último
  cambio (con `version` cuando haga falta).
- Los identificadores son **UUID v7**: el escritorio podrá generarlos sin conexión. Cuando se construya la sincronización, los
  esquemas de creación aceptarán un `id` opcional y se añadirá `POST /sync/push` y `GET /sync/pull?since=`.
- Empaquetado previsto: aplicación de escritorio (Electron o Tauri) sobre la misma API en local, con exportación de respaldo y
  cola de sincronización. **Nada de eso se construye aún**; esta ADR solo evita decisiones que lo impidan.

## Consecuencias
- Un negocio interno puede estar aprobado y operar sin exponerse; cambiar a público es un interruptor.
- Cada consulta pública nueva DEBE partir de `visibleListingsCte` o filtrar `publicStoreEnabled` (hay pruebas de no filtración).
- Las ventas internas no alimentan comisiones ni facturación electrónica: si el negocio necesita comprobantes, sigue siendo
  responsabilidad suya (o de un módulo posterior con su propio emisor, invariante 9).
