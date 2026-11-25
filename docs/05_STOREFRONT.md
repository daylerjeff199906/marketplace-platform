# 05 — UX y lógica de la tienda pública

## Mapa de rutas Next.js App Router

| Ruta | Pantalla | Datos y acciones reales |
|---|---|---|
| `/` | Inicio editorial | categorías, featured listings aprobados, comerciantes relevantes |
| `/buscar?q=...` | Resultados | buscar por título, marca, categoría; server pagination |
| `/categorias` | Categorías | árbol de categorías con conteos |
| `/categoria/[slug]` | Listado filtrado | precio, marca, vendedor, disponibilidad, orden |
| `/producto/[slug]` | Detalle | fotos, variantes, descripción, ofertas, vendedor, stock |
| `/tiendas/[slug]` | Perfil del merchant | datos públicos, ofertas, política de envío/devolución |
| `/carrito` | Carrito | agrupar por merchant, modificar cantidades, subtotal y costo estimado |
| `/checkout` | Checkout | dirección/ubigeo, desglose por merchant, términos, resumen |
| `/checkout/[id]/pagos` | Pagos múltiples | cada seller order con link/estado; confirmación solo tras webhook |
| `/checkout/[id]/resultado` | Resultado | pagado/parcial/pendiente/error, acciones siguientes |
| `/ingresar` / `/registro` | Acceso | validaciones, términos, recuperación |
| `/cuenta` | Perfil | datos, direcciones y preferencias |
| `/cuenta/pedidos` | Historial | lista y estado por seller order |
| `/cuenta/pedidos/[id]` | Detalle | líneas, pago, envío, CPE disponible, devolución |
| `/cuenta/seguridad` | Seguridad | cambio contraseña, sesiones, MFA si aplica |

## Componentes

`EditorialHero`, `CategoryNav`, `ProductCard`, `ProductGallery`, `VariantSelector`, `MerchantOfferCard`, `StockIndicator`, `CartMerchantGroup`, `OrderSummary`, `CheckoutProgress`, `AddressFormPeru`, `PaymentStatusCard`, `OrderTimeline`, `InvoiceDownload`.

## Ficha de producto

- Mostrar título, marca, categoría, fotos, variantes disponibles, información del comerciante, precio y disponibilidad.
- Si una variante tiene varias ofertas activas, listarlas por precio y criterios claros, evitando comparar shipping solo por precio base.
- No inventar ratings/reviews. Si no existe moderación de opiniones, no mostrar estrellitas ficticias.
- `Agregar al carrito` exige variante/listing real y consulta disponibilidad de servidor.

## Checkout multivendedor

1. Revalidar carrito con stock y precios actuales; avisar variaciones con selección explícita si afectan total.
2. Seleccionar dirección Perú con UBIGEO y teléfono; validar costo de envío por comercio (MVP tabla/manual configurada).
3. Presentar **orden separada por vendedor**, subtotal, impuesto si corresponde, comisión no necesariamente visible comprador, envío y total.
4. Crear Checkout + SellerOrders + reservas transaccionales; cada SellerOrder crea su propio PaymentIntent/CheckoutURL.
5. Mostrar progreso de pago individual: `Pendiente`, `Confirmado`, `Fallido`, `Reembolso en curso`. La vista de éxito refleja la BD, no el query param `success`.
6. Conservar pagos exitosos si otro falla; permitir retry seguro únicamente del seller order pendiente.
7. Generar confirmación por subpedido con referencia, comprobante cuando exista, estado de despacho, soporte.

## Estados diseñados

- Home sin productos destacados: mostrar categorías y CTA alternativo, no mocks.
- Búsqueda sin resultados: sugerencia de filtros y limpiar búsqueda.
- Merchant suspendido: ocultar compra, historial preservado.
- Sin stock: inhabilitar CTA y alternativa de otras ofertas.
- Pérdida de conexión: mensaje y botón de reintento sin duplicar checkout.
- Checkout parcial: banner y tarjetas por subpedido con detalle de qué se cobró y qué no.
- Documento fiscal pendiente: etiqueta `En proceso`; nunca botón PDF si no existe.

## SEO y rendimiento

- Server Components cuando convenga, render SSR/ISR para contenido público; metadatos y canonical por producto, sitemap/robots, imágenes optimizadas, caché controlado para precios/stock dinámicos.
- Notificar al comprador cuándo los resultados fueron actualizados; no vender sobre disponibilidad obsoleta.
- Data de perfil/pedido no indexable; endpoints protegidos no cacheados públicamente.
