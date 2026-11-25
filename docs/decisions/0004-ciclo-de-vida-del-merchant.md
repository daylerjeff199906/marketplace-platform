# ADR-0004 — Ciclo de vida del Merchant y reglas de edición

- **Estado:** aceptada (Fase 1)
- **Contexto:** docs/02 define `DRAFT | IN_REVIEW | APPROVED | SUSPENDED | REJECTED`; docs/06 añade `NEEDS_INFO` para la cola de solicitudes.

## Máquina de estados (`packages/contracts/src/merchant-status.ts`, única fuente)

| Acción | Desde | Hacia | Motivo |
|---|---|---|---|
| `submit` | DRAFT, NEEDS_INFO | IN_REVIEW | — |
| `approve` | IN_REVIEW | APPROVED | opcional |
| `request_changes` | IN_REVIEW | NEEDS_INFO | obligatorio (≥5) |
| `reject` | IN_REVIEW | REJECTED (terminal) | obligatorio |
| `suspend` | APPROVED | SUSPENDED | obligatorio |
| `reactivate` | SUSPENDED | APPROVED | obligatorio |

- Todo cambio pasa por `MerchantLifecycleService.transition`: una transacción con `UPDATE … WHERE status = <esperado>` (concurrencia optimista), `MerchantStatusEvent` (append-only por trigger), `AuditLog` y `OutboxEvent`. Reintentar una acción cuyo estado destino ya se alcanzó es **idempotente** (200, sin segundo evento); un estado incompatible devuelve 409.
- El merchant `PLATFORM` (único por índice parcial) no participa en el flujo de revisión.
- Solo `APPROVED` puede publicar ofertas; **aprobado no implica poder cobrar** (`canReceivePayments = false` hasta tener cuenta de cobro, Fase 4).
- **Edición:** en `DRAFT`/`NEEDS_INFO` el propietario edita todo; en `APPROVED` solo descripción, contacto y dirección (el nombre y los datos tributarios requieren soporte); en `IN_REVIEW`, `REJECTED` y `SUSPENDED` el perfil está bloqueado. Datos tributarios: solo `OWNER`.
- **RUC:** solo se valida el formato (11 dígitos, prefijo 10/15/17/20, dígito verificador). `MerchantTaxProfile.status = PENDING_VERIFICATION` hasta que un administrador lo verifique con evidencia (flujo pendiente). Un RUC activo pertenece a un único comercio (índice único parcial).
- **Visibilidad pública:** solo `APPROVED`; suspendidos/borradores devuelven 404 y se conserva el histórico.
