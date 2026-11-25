# 13 — Calidad, pruebas y seguridad

## Pirámide mínima de pruebas

1. **Unitarias:** comisiones, descuentos (si se activa), importes, redondeos, estado de checkout/orden/pago/factura, RBAC y reglas de seller.
2. **Integración:** PostgreSQL real/testcontainers, Prisma migrations, SQL transaccional de inventario, outbox, ledger, fiscal serie.
3. **Contrato:** DTO OpenAPI y adapters Payment/Fiscal con respuestas sandbox/mock explícitas.
4. **E2E:** Playwright para navegaciones críticas de buyer, admin y seller; prueba de compra completa en DEV.
5. **Seguridad:** pruebas automatizadas de aislamiento multi-tenant e intentos de editar IDs ajenos, rate limit, SSRF en URL de imágenes/webhooks, upload malicioso, CSRF/XSS.

## Test cases obligatorios

| Caso | Resultado |
|---|---|
| Usuario A lee pedido de Merchant B | 403/404 sin revelar datos |
| Staff sin permiso modifica RUC | 403 auditado |
| 20 compras intentan última unidad | solo una reserva exitosa |
| Webhook duplicado | solo 1 pago y 1 transición |
| Webhook firmado con importe incorrecto | cuarentena/error, no aprobar orden |
| Usuario manipula precio en body | precio servidor prevalece |
| Pago A OK + pago B rechazado | checkout parcialmente pagado |
| Refund parcial | ledger y estado correctos, sin borrar orden |
| Nueva tasa comisión | no altera orden histórica |
| Dos workers emiten mismo documento | mismo correlativo e intención, no doble emisión |
| Factura rechazada | pago permanece confirmado y fiscal incidente visible |
| Admin dashboard vacío | ceros reales / empty state, no mock |
| API o storage caído | errores claros, retry seguro y alertas |

## Seguridad

- Server-side authorization en todas las rutas; `MerchantContext` derivado de membresías, y política granular por recurso.
- Hash de passwords con algoritmo adaptativo moderno, reset token de un uso y expiración; sesiones con expiración, rotación, revocación y cookie HttpOnly.
- Admin MFA y reautenticación para cambios delicados. Cookies seguras y CSRF mitigado según estrategia de sesión.
- CORS lista explícita, CSP ajustada, headers adecuados, rate limit login/checkout/webhooks, protección contra enumeración de cuentas.
- Upload: extensiones/MIME reales, tamaño, antivirus escaneo si procesa documentos, guardar fuera de public web, URLs firmadas; no permitir rutas arbitrarias.
- Encriptar OAuth seller y credenciales fiscales, no loguear PII/secretos; segmentar acceso a documentos.
- Webhook: raw body, firma, deduplicación, fetch authenticated, monotonic state transitions.
- Política de retención y eliminación para datos personales que sea compatible con obligaciones fiscales/contractuales; auditoría de accesos sensibles.
- Dependencias con licencias y vulnerabilidades revisadas antes de release, no copiar código sin conocer licencia.

## Observabilidad y SRE

- JSON logs con `requestId`, `merchantId` anonimizable, `checkoutId`, `sellerOrderId`, `provider`, `eventId`, latency, severity y mensajes sin secretos.
- Métricas: tasa checkout, aprobación pago, webhook failures, outbox lag, worker retry/dead letter, invoice rejected, stock conflicts, errores 5xx, tiempo respuesta p95.
- Alertas al equipo para facturación rechazada, pagos no conciliados, órdenes stuck, backups fallidos, crecimiento de cola y caídas del API.
- Health endpoints separados: live (proceso) y ready (dependencias críticas); degradación si proveedor externo no responde, sin caer el API necesariamente.

## Criterio de terminado de una funcionalidad

- Modelos y migraciones aplicables; permisos, validación y endpoints documentados; UI responsive con carga/vacío/error/éxito; pruebas unit/integration y e2e donde crítico; logs; documentación; pruebas de build.
- El agente debe indicar exactamente qué comandos ejecutó y qué no pudo comprobar; no aceptar `TODO: connect backend later` como feature lista.
