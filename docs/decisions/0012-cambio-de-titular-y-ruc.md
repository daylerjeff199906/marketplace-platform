# ADR 0012 — Cambio de titular y de RUC de un comercio aprobado

- **Estado:** aceptada (21-nov-2026).

## Contexto
Los datos tributarios de un comercio aprobado estaban bloqueados sin una salida legítima: un cambio de RUC, de razón social o de titular exigía intervención manual en la base. Son cambios sensibles: el RUC es el emisor de los comprobantes (invariante 9), el titular es quien recibe el dinero y la identidad verificada pertenece a una persona.

## Decisión
1. **Trámite explícito con revisión** (`MerchantChangeRequest`, tipos `TAX_PROFILE` y `OWNERSHIP`): se pide, no se aplica; la plataforma aprueba o rechaza. Una sola pendiente por comercio y tipo (índice único parcial). Solo el titular la pide, con motivo, documentos ya subidos y reautenticación por contraseña (las cuentas de Google no tienen una; MFA llega en la Ola 3).
2. **Inmutabilidad**: una solicitud decidida no se modifica ni se borra (trigger), y decidir la reclama atómicamente (`UPDATE … WHERE status = 'PENDING'`): dos decisiones simultáneas no se aplican dos veces.
3. **Cambio de RUC**: un RUC distinto **no sobrescribe** el perfil anterior: pasa a `SUPERSEDED` (estado nuevo) para conservar el historial y los comprobantes ya emitidos, y se crea uno `PENDING_VERIFICATION`. El nivel de verificación se **recalcula** y, sin emisor verificado, los comprobantes nuevos quedan `ON_HOLD`. Con el mismo RUC solo se corrigen sus datos (los comprobantes guardan su propio snapshot del emisor).
4. **Cambio de titular**: el nuevo titular es un miembro activo con correo confirmado. Al aprobar: intercambio de roles en una transacción (índice de un solo propietario activo), **revocación de la cuenta de cobro** conectada (el dinero iría a la cuenta del titular anterior) y **reinicio de la verificación de identidad** (era de otra persona). Se registra el titular vigente al pedir: si cambió antes de decidir, la solicitud queda vieja.
5. **Auditoría y avisos**: acción `merchant.change_*` sin datos sensibles; evento `MerchantChangeDecided` por outbox y correo al solicitante y, en traspasos aprobados, al nuevo titular.

## Consecuencias
- Un comercio cuya habilitación dependía del RUC verificado deja de poder vender hasta que el administrador verifique el nuevo (Facturación › Emisores). Es deliberado: no se emite con un RUC no verificado.
- Tras un traspaso el nuevo titular debe conectar su cuenta de cobro y verificar su identidad antes de vender.
- La verificación del RUC sigue siendo manual (A25e) y la reautenticación es por contraseña hasta que exista MFA.
