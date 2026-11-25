# ADR-0009 (propuesta) — Evaluación: un solo comprobante por compra multi‑tienda

- **Estado:** propuesta, **sin decidir** · **Fecha:** 20-nov-2026
- **Origen:** pedido del producto: «que sea un solo comprobante para el cliente» cuando compra a varias tiendas.
- **Relacionada con:** AGENTS.md invariantes 1, 3, 8, 9; `docs/09_SUNAT_BILLING.md` («si la plataforma cambia a revendedor o merchant of record, revisar *todo*»); ADR-0007 y ADR-0008.

> Documento de ingeniería, no dictamen legal. Cualquier opción que cambie quién vende, cobra o factura exige validación de un contador y un abogado peruanos **antes** de implementarse.

## Qué se pide realmente (tres cosas distintas)

1. **Un solo documento tributario** para toda la compra.
2. **Un solo cobro** (un botón «Pagar todo», un cargo en el medio de pago).
3. **Una sola experiencia**: ver, descargar y entender todo en un lugar.

Hoy cada tienda cobra en **su** cuenta del proveedor (split 1:1) y factura con **su** RUC. Eso hace que (1) y (2) no sean posibles sin cambiar el modelo; (3) sí lo es.

## Opciones

### A. Estado actual + vista unificada (ya implementada)
«Comprobantes de tu compra» reúne en una pantalla todos los documentos; cada tienda emite el suyo.
- Riesgo legal: ninguno nuevo. Esfuerzo: hecho.
- No cumple (1) ni (2).

### B. Un paquete de compra no tributario (constancia + descarga conjunta)
Una **constancia de compra** (no es comprobante de pago) que resume la compra completa y adjunta/enlaza los comprobantes reales de cada tienda; descarga conjunta (ZIP) y un solo correo.
- Riesgo legal: bajo, **siempre que se rotule «constancia, no sustituye al comprobante de pago»**.
- Esfuerzo: pequeño (generación del resumen y ZIP a partir de datos que ya existen; PDF real requiere el generador, hoy inexistente).
- Cumple (3); no cumple (1) ni (2).

### C. «Pagar todo» en un paso (cobro secuencial por tienda)
Un botón que inicia el cobro de cada pedido uno tras otro (un cargo por tienda, sin salir de un flujo), con estado agregado.
- Riesgo legal: bajo (el dinero sigue yendo a cada vendedor).
- Esfuerzo: pequeño/mediano. Limitación: el comprador verá **N cargos** en su tarjeta y un pago puede fallar mientras otro pasa (ya soportado: `PARTIALLY_PAID`).
- Cumple (3) y parcialmente (2); no cumple (1).

### D. Plataforma como vendedor de registro / revendedor (*merchant of record*)
La plataforma cobra **todo** al comprador y emite **un solo comprobante** con su RUC; los vendedores le facturan a la plataforma (compra B2B) y la plataforma les liquida.
- **Cumple (1), (2) y (3).**
- **Cambia el negocio, no solo el sistema:**
  - Invariantes: la plataforma deja de ser «un merchant más» (1), el `SellerOrder` pasa a ser abastecimiento interno (3), **la plataforma custodia fondos** y el «no custodia» deja de ser cierto (8), y el emisor del comprobante cambia (9).
  - Fiscal: IGV y crédito fiscal sobre las compras a vendedores, facturas de compra de cada vendedor, posibles detracciones/retenciones/percepciones, régimen de la plataforma, y responsabilidad tributaria por **todas** las ventas.
  - Regulatorio: recibir y repartir dinero de terceros puede encuadrarse en normativa de servicios de pago (consultar SBS/BCRP con un abogado). Hoy el split del proveedor evita ese riesgo.
  - Operativo: la plataforma responde ante el comprador por garantía, devoluciones y contracargos de todos los vendedores; hay que liquidar a vendedores (módulo de **liquidaciones**, hoy inexistente).
  - Técnico: nuevo flujo de cobro único (un `PaymentIntent` por checkout), ledger con cuenta por pagar a vendedores, factura de compra de cada vendedor, reparto de reembolsos y notas de crédito por línea de tienda, y reescritura de la lógica de emisor. Es un proyecto de la magnitud de una fase completa, con riesgo alto de rehacer decisiones ya probadas (ADR-0007/0008).

### E. Comprobante único «por intermediación» (solo la comisión)
La plataforma emite **un** comprobante, pero únicamente por su **servicio de intermediación** (comisión) al vendedor.
- No es lo que se pidió (no documenta la venta al comprador) y no reduce documentos para el cliente. Se mantiene como pendiente independiente (`CommissionCharge`).

## Comparación

| Opción | Un doc tributario | Un cobro | Una experiencia | Riesgo legal | Esfuerzo |
|---|---|---|---|---|---|
| A (hecha) | no | no | parcial | ninguno | hecho |
| B constancia + ZIP | no | no | **sí** | bajo | pequeño |
| C «Pagar todo» | no | parcial | **sí** | bajo | pequeño/mediano |
| D merchant of record | **sí** | **sí** | **sí** | **alto** | **muy alto** |
| E solo comisión | no | no | no | medio | mediano |

## Recomendación

1. **Hacer B + C ahora**: dan al cliente la sensación de una sola compra (un resumen, un botón de pago, una descarga) sin tocar la base legal ni lo ya verificado.
2. **No implementar D por defecto.** Solo si negocio decide ser vendedor de registro **y** un contador/abogado lo validan por escrito. En ese caso abrir un ADR propio con cambio de invariantes antes de escribir código.

## Preguntas para decidir D (si se desea explorar)

1. ¿La plataforma quiere asumir la venta (garantía, devoluciones, contracargos) de todos los vendedores?
2. ¿Su régimen tributario y flujo de caja admiten ser el vendedor de todo (IGV, retenciones, detracciones)?
3. ¿Los vendedores aceptarán facturar a la plataforma y cobrar por liquidación diferida?
4. ¿Qué opinión legal hay sobre custodia y reparto de fondos en Perú con el proveedor de pagos elegido?
5. ¿Hay urgencia comercial real, o la experiencia B + C resuelve la queja del cliente?
