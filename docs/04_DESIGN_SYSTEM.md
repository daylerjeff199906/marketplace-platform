# 04 — Design System del Marketplace (adaptación Awesomic)

> Referencia suministrada: `REFERENCIA_AWESOMIC_ORIGINAL.txt`. Adaptación de lenguaje visual, NO clon visual de una marca existente. Identidad propia: **dondeki.** (guía de marca aprobada, ver «Marca» abajo).

## Personalidad y dirección visual

- **Minimalismo editorial, tecnológico y juvenil**: lo comercial y la fotografía de los productos son protagonistas. 75–85 % blancos y neutros, 10–20 % grafito/verde bosque para estructura y 5–10 % lima para acciones y estados activos; el amarillo suave solo muy puntual.
- Storefront espacioso y fotográfico; admin/seller denso y operacional, pero coherente con el mismo sistema.
- **No shadows, no gradients, no glassmorphism, no neomorphism, no animaciones exageradas.** Bordes finos de 1px, superficies limpias, microinteracciones discretas.
- Diseño accesible, textos de fácil lectura, navegación sencilla y jerarquía tipográfica. Evitar mezclar estilos de apps diferentes.

## Tokens CSS obligatorios

```css
:root {
  --color-obsidian: #18181b; /* «ink» de la marca */
  --color-graphite: #27272a;
  --color-slate: #27272a;
  --color-iron: #3f3f46;
  --color-steel: #52525b;
  --color-fog: #71717a;
  --color-ash: #a1a1aa;
  --color-mist: #d4d4d8;
  --color-cloud: #e4e4e7;
  --color-paper: #fafaf9; /* «canvas» */
  --color-snow: #ffffff;
  --color-lime: #84cc16;
  --color-lime-hover: #a3e635;
  --color-lime-wash: #f7fee7;
  --color-forest: #14532d;
  --color-sun: #fde68a;
  --surface-canvas: var(--color-paper);
  --surface-card: var(--color-snow);
  --surface-subtle: #fafafa;
  --surface-dark: var(--color-graphite);
  --text-primary: var(--color-obsidian);
  --text-secondary: var(--color-steel);
  --border-default: var(--color-cloud);
  --font-ui: 'DM Sans', ui-sans-serif, system-ui, -apple-system, 'Segoe UI', sans-serif;
  --space-unit: 4px;
  --radius-card: 14px;
  --radius-panel: 14px;
  --radius-input: 10px;
  --radius-button: 12px;
  --radius-badge: 8px;
  --radius-pill: 10000px;
  --page-max-width: 1200px;
  --focus-outline: 3px solid #14532d;
}
```

**Tipografía:** referencia usa *Cosmica* (no incluida ni se debe descargar sin licencia). La implementación empieza con **DM Sans** disponible legalmente o fuentes del sistema. Si el propietario aporta Cosmica con licencia, activar como reemplazo global, nunca compartir archivos de fuente en repos públicos sin autorización.

**Lima `#84cc16`:** acción primaria, selección, contadores y punto de marca; **nunca como texto pequeño sobre blanco** (sobre lima el texto va en grafito `#18181b`). **Bosque `#14532d`:** estructura (panel de marca de las pantallas de acceso, banda de «vender»), foco visible y chips activos con texto blanco. **Amarillo `#fde68a`:** toldo del isotipo y énfasis de baja intensidad. El rojo/ámbar/verde funcionales nunca se sustituyen por colores de marca. Estados funcionales (aprobado/rechazado/advertencia) pueden utilizar colores semánticos accesibles; solo para comunicar estado y siempre con texto+ícono, nunca solo color.

## Tipografía, radios, spacing

| Contexto | Tamaño | Peso | Notas |
|---|---|---|---|
| Hero escritorio | 56–64px | 600 | line-height 1.12, titular editorial |
| Encabezado sección | 32–40px | 600 | tienda |
| Admin título página | 24–32px | 600 | no usar 64px en backoffice |
| Card title | 18–20px | 600 | jerarquía compacta |
| Body normal | 14–16px | 400–500 | UI comercio |
| Metadata / badge | 12–13px | 400–500 | mantener contraste |

- Sistema de espaciado múltiplos de 4px: 4,8,12,16,20,24,28,32,40,48,64,80.
- Storefront máximo de 1200px para página; secciones 64–80px de separación en desktop, 36–48px en móvil.
- Storefront cards editoriales **36px** radio, 1px borde; tarjetas de productos 20–28px si la densidad lo necesita.
- Panel administrativo y seller: tarjetas **20px** radio, modal/drawer 20px, inputs/botones **14px**, badges **12px**; cambiar deliberadamente del radio grande editorial por legibilidad de grillas densas.
- Nav CTA tipo pill solo cuando exista justificación editorial; los botones del sistema usan radio 14px.

## Componentes compartidos `packages/ui`

`Button`, `IconButton`, `TextField`, `PasswordField`, `Select`, `Combobox`, `SearchInput`, `Textarea`, `MoneyInput`, `DateRangePicker`, `Badge`, `StatusBadge`, `Card`, `Dialog`, `Drawer`, `Sheet`, `Tabs`, `DataTable`, `Pagination`, `Breadcrumb`, `Toast`, `Alert`, `Tooltip`, `EmptyState`, `Skeleton`, `FormField`, `RadioGroup`, `Checkbox`, `FileUploader`, `ProductImage`, `Price`, `MerchantBadge`, `OrderTimeline`, `FilterBar`, `MetricCard`.

### Reglas de componentes

- Botón primario: fondo lima `#84cc16`, texto grafito, sin sombra, radio 12px, mínimo 44 px de alto, hover `#a3e635`. Botón secundario: fondo blanco, borde `#ececee`, tinta oscura.
- Inputs: fondo blanco, borde 1px `#d4d4d8` o `#ececee`, radio 14px, label visible, placeholder NO reemplaza label; error accesible, foco visible.
- Cards: fondo blanco, 1px `#ececee`, sin sombras; imágenes cuadradas o 4:5 con `object-fit:cover`; fotografía nítida, real, sin overlays artificiales.
- Badges de producto/categoría: bordes 1px, radio 12px; badges de estado admin con texto inequívoco y semántica de color limitada.
- Tablas: encabezados compactos, filas 48–56px, filtros, ordenamiento, checkbox solo si bulk actions reales, acciones con menús accesibles, sticky encabezado si tabla larga.
- Paneles sin tarjetas gigantes: priorizar información accionable, resumen y estado actual; no saturar con métricas decorativas.

## Patrones globales UX

- **Sidebar admin/seller:** fija o sticky, contraíble en desktop; navegación superior compacta, breadcrumbs, búsqueda contextual, menú de usuario, merchant switcher en seller.
- **Estado vacío:** indicar por qué no hay datos y CTA viable (`Crear producto`, `Configurar pagos`, `Invitar miembro`).
- **Errores:** texto contextual, `retry` idempotente, preservar formularios. No mostrar `500` sin explicación.
- **Confirmación de acciones irreversibles:** modal explícito y motivo; para devolución/ajuste financiero, exigir permisos y registrar auditoría.
- **Tablas grandes:** filtros persistentes en query params, paginación server-side y exportación acotada.
- **Responsive:** móvil 360px+, tablet 768px+, desktop 1024px+; en móvil, tablas transicionan a tarjetas accesibles o scroll horizontal informado.
- **Accesibilidad:** foco visible, landmarks, contraste WCAG AA, etiquetas, errores asociados, controles 44px táctiles cuando sea posible, `aria-live` para cambios relevantes.
- **Animación:** 120–200ms en interacciones pequeñas; respetar `prefers-reduced-motion`.
- **Carga de imágenes:** placeholders neutrales sobrios, atributos alt significativos para fotografía de productos, sin imágenes aleatorias a modo de catálogo real.

## Storefront — composición

- Navbar blanca sticky con categorías, búsqueda central, cuenta/carrito y CTA de vendedor solo donde aporte.
- Hero en grid editorial con headline 56–64px, copy 15–16px, CTA principal oscuro, imagen de producto/colección real al lado; sin falsas marcas asociadas.
- Colecciones: foto superior, tarjetas 36px en secciones destacadas; fichas transaccionales más compactas. Filtros a izquierda en escritorio, drawer móvil.
- Categorías, productos destacados, comerciantes y beneficios; iconografía escasa.
- Checkout: máxima claridad, precio por merchant, líneas y pasos; no usar hero editorial.

## Admin — composición

- Background `#f4f4f5`; sidebar y topbar blancos; separadores 1px; contenedores por debajo del pliegue de scroll; KPIs 3-4 con textos de periodo.
- Encabezado: breadcrumb, título 28px, descripción breve, CTA contextual a la derecha.
- Zona principal: barra filtros + data table con vistas guardadas cuando sea útil; lateral details sheet y timeline.
- Dashboard: atención operativa primero (pagos pendientes de conciliar, comercios por revisar, CPE rechazados, pedidos retrasados), luego ventas y comisiones.
- No usar naranja como semáforo de errores ni convertir todas las métricas en badges naranjas.

## Seller — composición

- Mismo esquema de admin con menos módulos y lenguaje sencillo. Primera sesión guiada por un checklist: perfil -> RUC -> aprobación -> cuenta de cobro -> primer listing -> stock -> publicar.
- Pantallas de inventario y pedidos optimizadas para trabajo repetitivo; evitar formularios enormes sin secciones.
- Diferenciar en dashboard ventas pagadas, comisiones, devoluciones y monto estimado; nunca presentar saldo estimado como dinero recibido.

## Entregables visuales verificables

- `packages/ui` con tokens CSS/Tailwind y galería de componentes si es viable.
- 3 shells responsive, al menos dashboard admin, listado de producto storefront, formulario de listing seller y checkout implementados con datos reales.
- Capturas desktop/móvil y prueba manual de contraste, teclado y estados vacíos/errores.

## Marca

- Nombre: **dondeki.** (`APP_NAME=dondeki`; antes «sumatia»). Eslogan «¿Dónde? Aquí.»; propuesta «Muchas tiendas. Un solo lugar.». Paquete en `docs/brand/dondeki/` (SVG de trazados, README, `brand-tokens.json`, `referencia-aprobada.png`). La guía de diseño web (skill «dondeki-web») fija: Poppins para títulos y marca, Inter para interfaz; **pendiente de adoptar** (hoy se usa DM Sans, ver abajo).
- En la interfaz se usa `BrandLogo` de `@marketplace/ui`: `principal` sobre fondo claro (cabecera de la tienda, panel lateral), `invertido` sobre fondo oscuro (panel de marca de las pantallas de acceso) e `isotipo` en espacios reducidos (menú lateral contraído). Los SVG se sirven desde `public/brand/` de cada app.
- Iconos por convención de archivos de Next en `src/app/` de cada app: `favicon.ico` (16/32/48), `icon.svg` (icono de app: isotipo sobre bosque), `apple-icon.png` (180, fondo bosque a sangre). La tienda tiene además `opengraph-image.png` (1200×630) y, junto con el panel de vendedor, `manifest.ts` con iconos 192/512 en `public/icons/`.
- Nunca deformar, recolorear ni agregar sombras o degradados al logo; el lima no se usa como texto pequeño sobre blanco.

