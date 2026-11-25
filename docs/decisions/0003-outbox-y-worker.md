# ADR-0003 — Outbox transaccional y worker

- **Estado:** aceptada (Fase 1)
- **Contexto:** notificaciones, facturación y conciliaciones deben ocurrir fuera de la petición HTTP (AGENTS.md). Redis no es fuente de verdad (docs/01).

## Decisión

- Todo hecho de dominio que deba notificarse inserta un `OutboxEvent` **en la misma transacción** que el cambio (`OutboxService.enqueue(tx, …)`), con `dedupeKey` único para que el mismo hecho no genere dos eventos (p. ej. `merchant-status:<statusEventId>`).
- El worker (`apps/worker`) programa un *job scheduler* de BullMQ (`outbox-poll`) que drena lotes de la tabla. La fuente de verdad es PostgreSQL; Redis solo coordina la cadencia.
- **Reclamo con lease:** `SELECT … FOR UPDATE SKIP LOCKED` + `availableAt = now()+60 s` + `attempts+1`. Varios workers pueden correr en paralelo sin duplicar; un worker que muere libera el evento al vencer el lease. Fallos → backoff exponencial (5 s … 15 min); al agotar `OUTBOX_MAX_ATTEMPTS` el evento deja de reclamarse y queda visible con `lastError` (cola muerta consultable por SQL).
- **Consumidores idempotentes:** cada envío crea una fila `Notification` única por `(sourceEventId, channel, template, userId)`; una reentrega de un evento ya enviado no reenvía el correo.
- **Secretos en eventos:** los tokens de verificación/reset viajan **cifrados** (AES-256-GCM, `TOKEN_ENCRYPTION_KEY`) dentro del payload; en BD solo existe además su hash SHA-256. El evento no es utilizable sin la clave.
- Adaptador de correo: SMTP con timeouts (Mailpit en desarrollo). Eventos sin consumidor se marcan procesados para no bloquear la cola.

## Consecuencias

- Latencia de entrega = intervalo de poll (2 s por defecto). Si se necesita menos, añadir `LISTEN/NOTIFY` sin cambiar el contrato.
- Los eventos de fases posteriores (`PaymentApproved`, `SellerOrderPaid`, `InvoiceRejected`…) usarán el mismo mecanismo; solo se registran handlers.
