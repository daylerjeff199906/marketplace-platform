# 17 — Plan: «Quiero vender» (alta del vendedor, Google y verificación opcional)

_Propuesta para decidir **antes** de programar. Fecha: 20-nov-2026._

## 1. Problema

Hoy no existe un camino claro para quien quiere vender:

- No hay una página pública «Vender en Marketplace» (la raíz del panel redirige a `/dashboard`).
- El alta es solo con **correo y contraseña** (`/registro`); **no hay inicio de sesión con Google**.
- El asistente tiene 4 pasos (Negocio → Ubicación → **Datos tributarios** → Revisar) y el requisito para enviar a revisión incluye el **RUC obligatorio**: un emprendedor que recién empieza no puede avanzar.
- Los documentos se suben en otra pantalla (`/settings/documents`), sin conexión con el alta.
- No se explica qué se necesita, cuánto demora ni qué se puede hacer mientras se espera.
- «Cuenta de cobro» y «datos fiscales» aparecen como tareas sueltas, sin orden.

## 2. Principios del nuevo flujo

1. **Entrar fácil, pedir lo mínimo y verificar después.** Nadie queda bloqueado por no tener RUC o documentos.
2. **Los datos de identidad son opcionales, pero se pueden dar:** si el vendedor los ingresa, quedan **«por verificar»** y puede sumar confianza y beneficios; si no, sigue vendiendo con límites.
3. **La verificación es por niveles**, no un sí/no: crece a medida que el vendedor aporta evidencia.
4. **Nunca se afirma algo que no está verificado** (insignias y textos honestos).
5. **No se inventa fiscalidad:** sin RUC verificado, el vendedor **no emite comprobantes electrónicos** (invariante 9). Lo que eso implica para su venta lo decide el contador (ver §9).
6. Todo paso se **guarda** y se puede **retomar** (también desde otro dispositivo).

## 3. El recorrido (lo que verá una persona que quiere vender)

```text
Landing pública "Vender"  →  Crear cuenta (Google o correo)  →  [confirmar correo]  →
Asistente de alta (5 pasos, guardado automático)  →  Envío a revisión  →
Estado "En revisión"  →  Aprobado  →  Primeros pasos (checklist)  →  Primera venta
```

### 3.1 Landing pública `/vender` (en la tienda y enlazada desde el panel)
- Qué ofreces (tienda propia, cobros directos a su cuenta, panel, comprobantes).
- **Qué necesitas** (solo lo mínimo) y **qué es opcional**.
- Comisión, tiempos de revisión y preguntas frecuentes (cifras reales o «a definir», nunca inventadas).
- Botones: **«Continuar con Google»** y **«Crear cuenta con correo»**.

### 3.2 Crear cuenta
- **Con Google:** un clic; el correo ya llega verificado.
- **Con correo:** como hoy (confirmación por enlace).
- Si ya tiene cuenta de comprador con ese correo, se **reutiliza** la misma persona (una cuenta, varias audiencias) tras confirmar.

### 3.3 Asistente de alta (5 pasos, guardado automático)

| Paso | Qué pide | Obligatorio |
|---|---|---|
| **1. Tu negocio** | Nombre de la tienda, enlace (`slug`), **tipo: «Emprendedor / persona natural» o «Empresa»**, categoría principal, descripción corta | Nombre y tipo |
| **2. Contacto y ubicación** | Teléfono/WhatsApp, correo de contacto, ubigeo y dirección de despacho | Sí |
| **3. Identidad (opcional)** | Tipo y **número de documento** (DNI, CE o RUC) y/o razón social; subir documento de respaldo | **No** |
| **4. Cómo cobrarás** | Explicación y botón «Conectar cuenta de cobro» (se puede hacer después de ser aprobado) | **No** (pero sin esto no se vende) |
| **5. Revisar y enviar** | Resumen, **aceptar términos** y enviar | Términos |

**Paso 3 en detalle (lo que pediste):**
- «Si quieres, agrega tu documento. Es **opcional**: puedes empezar a vender sin él, pero tu tienda aparecerá **sin verificar** y con límites.»
- Si ingresa un número: se valida el **formato** (DNI 8 dígitos; CE 9–12; RUC con dígito verificador) y queda **«Por verificar»**. No se afirma que sea válido ante RENIEC/SUNAT.
- Puede subir una foto/PDF de respaldo (reutiliza el módulo de documentos ya hecho). Al subirlo, pasa a **«En verificación»**.
- Si es RUC: se ofrece crear el **perfil tributario** (ya existe) para poder **emitir comprobantes** cuando el admin lo verifique.

### 3.4 Después de enviar
- Pantalla de estado con **qué falta** (si algo), **qué puede hacer mientras espera** (preparar su catálogo en borrador) y **tiempo estimado** (dato real del proceso, no inventado).
- Correo en cada cambio de estado (ya existe para aprobado/observado/rechazado).

### 3.5 Aprobado: «Primeros pasos»
Checklist ordenado (ya existe el esqueleto): conectar cuenta de cobro → crear la primera publicación → cargar stock → tarifa de envío → (opcional) **verificar mi identidad** para subir de nivel.

## 4. Niveles de verificación (el corazón de la propuesta)

| Nivel | Cómo se llega | Qué ve el comprador | Qué puede hacer el vendedor |
|---|---|---|---|
| **0 · Registrado (sin verificar)** | Alta aprobada con datos mínimos | «Vendedor nuevo» (sin insignia de verificación) | Vender con **límites** (ver abajo); no emite comprobantes electrónicos |
| **1 · Identidad en verificación** | Ingresó número de documento y/o subió respaldo | «Verificación en proceso» | Igual que el nivel 0 |
| **2 · Identidad verificada** | Un admin acepta el documento y los datos coinciden | Insignia **«Identidad verificada»** | Límites ampliados |
| **3 · Negocio verificado** | RUC verificado por el admin (ya existe en `/billing/issuers`) + conexión fiscal | Insignia **«Negocio verificado»** | **Emite comprobantes**, límites máximos |

- Estado del número de documento: `NO_INFORMADO → POR_VERIFICAR → VERIFICADO | RECHAZADO`.
- **Límites del nivel 0–1** (valores **a definir por negocio**, como ajustes de plataforma, no fijos en código): máximo de ofertas activas, tope por pedido y tope mensual de ventas. Propuesta inicial: 10 ofertas, S/ 1 000 por pedido, S/ 5 000 al mes.
- La verificación puede **subir** o **bajar** (si se rechaza o vence un documento) con auditoría.

## 5. Google (registro e inicio de sesión)

**Alcance:** «Continuar con Google» en **tienda** (compradores) y **panel del vendedor**. El **backoffice queda con contraseña + MFA** (no Google) hasta definir una política corporativa.

**Cómo funciona (OpenID Connect, flujo con código + PKCE):**
1. El usuario pulsa el botón; la API genera `state` y `nonce` (un solo uso, vencen en minutos) y redirige a Google.
2. Google devuelve un código a nuestra API; la API lo canjea **en el servidor** y valida el `id_token` (firma con las claves públicas de Google, `iss`, `aud`, `exp`, `nonce`).
3. Se usa el correo **solo si `email_verified = true`**.
4. Se crea o vincula la cuenta y se abre la **sesión opaca** de siempre (mismas cookies y reglas por audiencia).

**Reglas de seguridad:**
- Identidad externa guardada en una tabla aparte (`proveedor + sub de Google`), nunca por correo solamente.
- Si ya existe una cuenta con ese correo: **se vincula solo si el correo de la cuenta está verificado**; si no, se pide confirmar por correo (evita toma de cuentas).
- Una cuenta creada con Google **no tiene contraseña**; puede definir una para tener un segundo método. No se permite desvincular Google si es el único método de acceso.
- Los tokens de Google **no se guardan** (solo el identificador `sub`, correo y nombre).
- Redirect URIs exactas por entorno; límites de tasa; auditoría de vinculación/desvinculación.
- Pruebas automáticas con un **proveedor Google simulado** (solo DEV/TEST); la integración real **no se puede verificar** hasta tener credenciales.

**Lo que necesito de ti para Google real:** crear un proyecto en Google Cloud, pantalla de consentimiento y un **ID de cliente OAuth** (y su secreto), con las URL de redirección que te indicaré. Mientras tanto se construye todo con el simulado.

## 6. Cambios técnicos

**Datos**
- `UserIdentity` (`userId`, `provider`, `subject` único, `email`, fechas).
- `Merchant`: `sellerKind` (`INDIVIDUAL` | `BUSINESS`), `verificationLevel` (0–3, calculado y auditado), `identityDocType`, `identityDocNumber` (opcional; se guarda **cifrado** y con huella para detectar duplicados, y se muestra **enmascarado**), `identityDocStatus`, `onboardingStep`.
- `MerchantTaxProfile` pasa a **opcional** para enviar a revisión (el RUC sigue siendo necesario para facturar).
- Ajustes de plataforma para los **límites** de vendedores sin verificar.

**Reglas**
- Checklist de envío a revisión: correo confirmado (Google ya lo cumple), negocio + contacto + dirección + términos. **El RUC y los documentos dejan de ser requisito.**
- Aprobación del admin con criterios claros (sin documentos se puede aprobar al nivel 0).
- Límites aplicados **en el servidor** (checkout y publicación): oferta nº 11 → error claro; pedido sobre el tope → problema en el checkout.
- Un DNI/RUC duplicado en otro comercio no bloquea, pero **alerta** al admin.

**Pantallas**
- Tienda: `/vender` (landing), botón Google en `/ingresar` y `/registro`.
- Vendedor: registro con Google, asistente de 5 pasos con progreso guardado, estado de revisión mejorado, tarjeta «Verifica tu identidad» en el dashboard, página `/settings/verification`.
- Admin: cola de solicitudes con nivel y límites, acción «Verificar identidad» (reutiliza la revisión de documentos), filtro por nivel, ajustes de límites.
- Tienda pública: insignias honestas por nivel.

## 7. Fases de entrega (cada una verificable)

| Fase | Contenido | Tam. | Depende de |
|---|---|---|---|
| **P1** | Datos y reglas: RUC/documentos **opcionales**, `sellerKind`, niveles, estados del documento, límites configurables y su aplicación en el servidor | M | — |
| **P2** | Asistente de 5 pasos con guardado y reanudación; checklist nuevo; estados y correos | M | P1 |
| **P3** | Landing `/vender` y mejora del registro y del estado «en revisión» | S | P2 |
| **P4** | Google: `UserIdentity`, flujo OIDC (con proveedor simulado), vinculación segura, botones en tienda y vendedor | M | — (en paralelo) |
| **P5** | Verificación: pantalla del vendedor, acciones del admin, insignias y alertas de duplicados | M | P1 |
| **P6** | Pruebas E2E del recorrido, documentación y ADR | S | todas |

## 8. Criterios de aceptación
- Una persona **sin RUC ni documentos** completa el alta, es aprobada y publica su primera oferta con límites claros.
- Quien ingresa un DNI/RUC queda **«Por verificar»**, nunca «verificado» hasta que un admin lo acepte.
- Con **Google** se crea la cuenta y se entra al panel en pocos pasos; no se puede suplantar a otra cuenta por coincidencia de correo.
- Los límites se aplican en la API aunque el cliente los ignore.
- El comprador ve la insignia **correcta** de cada tienda.
- Un vendedor sin RUC verificado **no emite** comprobantes; sus comprobantes quedan en espera (comportamiento actual).

## 9. Decisiones tomadas (20-nov-2026)

> **Este plan se implementó con estas decisiones, que cambian lo propuesto arriba.** Donde el plan habla de «límites» para vendedores sin verificar, **ya no aplican**: sin verificar no se vende.

1. **Sin verificar no vende, pero sí muestra su catálogo.** Un comercio aprobado y sin verificar puede cargar productos, stock y tarifas y su catálogo se ve en la tienda, pero la compra está deshabilitada (carrito, checkout y reserva lo rechazan en el servidor). Vender exige: comercio aprobado **y** identidad verificada (o RUC verificado) **y** cuenta de cobro conectada.
2. **Límites por monto/ofertas: no se implementan** (no aplican con la decisión 1).
3. **Comprobantes del vendedor sin RUC: no se implementa nada todavía.** Se mantiene el comportamiento anterior (comprobantes en espera sin emisor verificado).
4. **Google también para compradores** (tienda y panel del vendedor). El backoffice sigue con contraseña.
5. **Tipos de vendedor:** «Emprendedor / persona natural», «Empresa» y «Tienda online o marca».
6. **Verificación manual** por un administrador (sin integración con RENIEC/SUNAT por ahora).
7. **Los cobros no dependen de verificar la identidad** en la plataforma: conectar la cuenta de cobro es un paso independiente (el proveedor de pagos hace su propia verificación).

### Estado de implementación
Implementado y probado (180 pruebas de integración de la API, unitarias de contratos/validadores/core/API): datos y niveles, bloqueo de venta, documento opcional «por verificar», asistente de 5 pasos con progreso guardado, `/vender`, Google (IdP simulado + cliente Google real **no verificado contra Google**), panel de verificación del vendedor, revisión y filtro en el admin, correo de resultado. Ver `docs/15_ESTADO_IMPLEMENTACION.md` y `docs/decisions/0010-onboarding-vendedor-verificacion-google.md`.

## 10. Riesgos y notas
- **Fiscal/legal (decisión 3):** el punto más sensible; no se implementa ninguna promesa sin validación.
- **Datos personales:** DNI y documentos son sensibles: cifrados, enmascarados, con auditoría y acceso por permiso (se reutiliza lo hecho). Falta la política de protección de datos (Ley 29733) ya listada en el plan general.
- **Abuso:** cuentas falsas con Google o correos descartables: límites por nivel, límites de tasa, revisión del admin y detección de duplicados.
- **Google real** no se puede probar sin credenciales: queda marcado como «no verificado contra Google» hasta entonces.
