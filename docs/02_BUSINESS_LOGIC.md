# 02 — Reglas de negocio obligatorias

Usar SHALL/MUST como requisitos ejecutables. Cada regla crítica debe tener test.

## Merchants y onboarding

- `Merchant.type = PLATFORM | THIRD_PARTY`; `Merchant.status = DRAFT | IN_REVIEW | APPROVED | SUSPENDED | REJECTED`.
- Un merchant no aprobado no publica ofertas visibles ni recibe pagos productivos. La cuenta PLATFORM se crea por seed seguro en el backend, no por una opción pública de registro.
- El owner puede invitar staff; cambios de titularidad/RUC, cuenta de cobro y roles de finanzas requieren autorización reforzada y auditoría.
- Un `User` puede pertenecer a varios merchants; un token/session debe seleccionar contexto válido, no confiar en un header sin comprobar membresía.
- Suspender un merchant impide nuevas compras, pero conserva históricos y permite atender obligaciones existentes de forma controlada.

## Catálogo y ofertas

- `Product` describe modelo de artículo; `ProductVariant` combina atributos; `Listing` pertenece a un merchant y apunta a una variante. Solo `Listing` vende.
- Para MVP, seller puede proponer productos nuevos. Moderación admin controla contenido público; dos artículos duplicados podrán coexistir hasta activar deduplicación posterior.
- `Listing` necesita precio válido, moneda, imágenes y estado (`DRAFT | PENDING_REVIEW | ACTIVE | PAUSED | REJECTED`). `sellerSku` único por merchant (o al menos por merchant+almacén según negocio definido).
- Cambiar nombre/imagen/precio de catálogo no altera snapshots de órdenes ya confirmadas.
- No mostrar oferta suspendida, sin stock (salvo política preorder explícita) o merchant no aprobado como comprable.

## Inventario

- Saldo por `listingId + warehouseId`: `onHand`, `reserved`, `available = onHand - reserved`; todos enteros >=0.
- Al iniciar checkout, reservar unidades atómicamente, con TTL. La reserva es única por checkout + listing + origen. Un checkout cancelado/liberado no consume stock.
- Solo pago confirmado consume la reserva y reduce `onHand` y `reserved` en una transacción; una sola vez. Expiración verifica payment status antes de liberar, contempla webhooks tardíos mediante reconciliación.
- Transferencias, entradas, ajustes y devoluciones crean `InventoryMovement` inmutable; corrección = nuevo movimiento compensatorio.

## Carrito/checkout

- Recalcular precios, descuentos e impuestos en servidor, nunca aceptar `unitPrice` de cliente. Snapshot por ítem incluye listing, seller, impuestos, moneda, nombre, SKU, condiciones.
- Checkout agrupa `sellerOrders` por merchant y shipping group. Presupuesto final debe mostrar subtotal, descuentos, envío e impuestos por vendedor antes de cobrar.
- Uno o varios seller orders pueden fallar; el checkout permite `PARTIALLY_PAID`; mostrar claramente órdenes confirmadas vs pendientes. No tratar carrito como un cargo 1:N automático.
- Estatus `CHECKOUT`: `DRAFT > PAYMENT_PENDING > PARTIALLY_PAID/PAID`; transiciones a CANCELED/EXPIRED aplican solo donde no exista pago aprobado. Reembolso tiene ciclo separado.
- `SELLER_ORDER`: `PENDING_PAYMENT > PAID > PREPARING > SHIPPED > DELIVERED`; cancelaciones/devoluciones y disputas son caminos auditados, no cambios de texto arbitrarios.

## Pagos

- Inicialmente `PEN`, con currency code por entidad. Persistir `amountMinor` como BigInt; serializarlo como string decimal en JSON para no romper JSON.stringify. Bases tributarias usar Decimal preciso.
- Payment Intent pertenece a 1 seller order. Cada intento tiene clave idempotente persistida y estado. No crear cargos duplicados si falla red o se recibe webhook repetido.
- Los pagos reales solo están `APPROVED` después de validar firma del webhook y confirmar ID, cuenta, merchant, moneda, importe y estado en API del proveedor. El redirect del browser por sí solo jamás aprueba.
- Venta PLATFORM cobra en cuenta plataforma; venta THIRD_PARTY requiere acuerdo/credenciales/vinculación legalmente habilitados del vendedor.
- Comisión marketplace se calcula con base definida en política, y aplica solo a ventas de tercero, con snapshot de la regla, impuestos y cargos según contrato.
- Separar `GMV`, `fee marketplace`, `fee provider`, `seller expected net`, `seller actually settled`, `refunds`, `chargebacks` y `tax withholdings`. Ninguno se confunde.
- Marketplace no custodia fondos ni promete saldo retirable, salvo diseño legal/regulatorio futuro.

## Facturación

- El emisor tributario se deriva del responsable comercial de la venta y de la estructura contractual, no del usuario autenticado ni de la pasarela.
- Factura/boleta/nota pertenece a TaxProfile concreto. Documentar la relación con SellerOrder o `CommissionCharge` (comprobante de servicio marketplace).
- SUNAT/PSE tienen estados externos; nunca escribir `ACCEPTED` sin constancia. Rechazo se conserva y se gestiona por flujo de corrección aplicable.
- Serie/correlativo son atómicos por emisor + tipo; reintentos NO asignan nuevo documento si existe uno para la misma intención. Guardar XML, PDF y CDR si corresponde.
- Una devolución no borra ni cambia el documento original: genera la operación tributaria correctiva adecuada cuando aplique.

## Envíos/devoluciones

- En el MVP, cada merchant administra despacho desde su panel. Cuota de envío por seller order; dirección con ubigeo Perú.
- Historial de tracking y eventos inmutables. Pedido no se puede marcar entregado antes de pagado/despachado salvo flujo autorizado.
- Devolución parcial o total altera saldo, inventario y CPE de forma coordinada **por pasos verificables**; una tarea fiscal fallida no invalida el refund monetario ya procesado.

## Cupones y promociones

- Fuera del primer vertical slice. Diseñar `PromotionScope` plataforma/merchant y un snapshot por orden; jamás permitir que descuento de un merchant afecte dinero de otro sin acuerdo explícito.

## Ejemplos de pruebas

- Vendedor B no puede editar stock de A.
- Dos compras simultáneas de la última unidad -> máximo una reserva exitosa.
- Doble webhook -> una sola transición y un solo asiento.
- Checkout de A+B: pago A aprobado, B rechazado -> `PARTIALLY_PAID`, A no se anula sin refund real.
- Cambio de tasa de comisión después de orden no cambia fee histórico.
- Al reintentar emisión fiscal con timeout no se numera dos veces ni se marca aceptado arbitrariamente.
