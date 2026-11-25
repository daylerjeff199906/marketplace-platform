# ADR 0011 — Envío por peso/volumen y recojo en tienda

- **Estado:** aceptada (21-nov-2026).

## Decisión
1. **Cálculo puro en `@marketplace/contracts`** (`billableGrams`, `shippingCost`): enteros (g, cm, unidad mínima), sin red; servidor y pruebas usan lo mismo. Peso facturable = mayor entre real y volumétrico (5 000 cm³ = 1 kg); sin peso declarado se usa el predeterminado del comercio.
2. **Tarifa por departamento ampliada** (peso base, costo por kg extra, peso máximo). El envío gratis por monto prevalece sobre el recargo; el peso máximo prevalece sobre todo (no se despacha).
3. **Recojo en tienda como forma de entrega del pedido** (`SellerOrder.fulfillment`), elegida por el comprador por comercio. Un pedido de recojo guarda un snapshot del lugar de retiro y no cobra envío (CHECKs en la base). Reutiliza el ciclo PAID → PREPARING → SHIPPED («listo para recoger») → DELIVERED con el transportista fijo «Recojo en tienda».
4. **La cotización separa lo comprable de lo no despachable**: los comercios sin cobertura a esa dirección salen de los totales pero se devuelven en `unavailable` para ofrecer el recojo.

## Consecuencias
- No se integra ningún transportista: cotización y tracking automáticos requieren convenios y credenciales (Ola 5).
- El peso de las variantes es opcional; sin él, la precisión depende del predeterminado del comercio.
- Las zonas siguen siendo por departamento; afinarlas (provincia/distrito) queda pendiente.
