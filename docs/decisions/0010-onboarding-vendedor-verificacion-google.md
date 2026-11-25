# ADR 0010 — Onboarding del vendedor, verificación por niveles y Google

- **Estado:** aceptada (20-nov-2026). Plan y decisiones: `docs/17_PLAN_ONBOARDING_VENDEDOR.md`.

## Contexto
El alta exigía RUC, no había ruta pública «Vender» ni inicio de sesión con Google, y quien recién empieza quedaba bloqueado.

## Decisión
1. **Aprobar no es habilitar a vender.** `merchantCanSell` = comercio aprobado y (plataforma o nivel ≠ `UNVERIFIED`). Se aplica en el servidor en tres puntos: `PurchasableService` (carrito/checkout), reserva atómica de inventario y los DTO públicos (`purchasable`, `acceptsOrders`).
2. **Nivel de verificación** (`UNVERIFIED`, `IDENTITY_VERIFIED`, `BUSINESS_VERIFIED`) lo fija solo un administrador; `recomputeVerification` lo deriva de evidencia (plataforma o RUC verificado → negocio; identidad verificada → identidad). CHECKs de BD impiden estados incoherentes.
3. **Documento de identidad opcional** (DNI/CE/RUC) con estados `NOT_PROVIDED/PENDING/VERIFIED/REJECTED`; solo se valida el formato. Verificación 100 % manual.
4. **Google (OIDC código + PKCE)**: puerto `OidcProvider` con adaptadores `google` y `fake` (solo DEV/TEST). Identidad federada en `UserIdentity` por `(provider, sub)`; correo solo si verificado; mitigación de pre-secuestro; estado en cookie AES-GCM; `ADMIN` excluido.
5. `MerchantTaxProfile` deja de ser requisito de envío; sigue siendo necesario para emitir comprobantes.

## Consecuencias
- Un vendedor nuevo puede armar y mostrar catálogo, no vender. Los límites por monto del plan original se descartaron.
- El número de documento se guarda en claro (enmascarado en listados): cifrar en reposo queda para el trabajo de datos personales.
- Google real requiere un cliente OAuth (`GOOGLE_CLIENT_ID/SECRET`, `OIDC_PROVIDER=google`) y las URI `…/api/v1/auth/google/callback` de tienda y vendedor; sin ellas solo está probado el IdP simulado.
