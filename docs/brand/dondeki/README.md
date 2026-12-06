# dondeki. — Identidad de marca

Fuente: guía de diseño web «dondeki-web» (paleta aprobada «verde lima + verde profundo + amarillo suave + grafito + blanco»).
`referencia-aprobada.png` es el tablero visual aprobado; es una **referencia**, no un archivo vectorial.

## Qué hay en esta carpeta
- `svg/`: logos y isotipo **redibujados como vectores** a partir del tablero (D con tienda, toldo amarillo, escaparate blanco con gesto amable). La palabra `dondeki.` está construida con trazos geométricos (sin fuentes), inspirada en Poppins semibold. **Son una aproximación**: si existe el vector oficial del diseñador, reemplazarlo manteniendo los nombres de archivo.
  - `dondeki-logo-principal.svg` (fondo claro) y `dondeki-logo-invertido.svg` (fondo oscuro).
  - `dondeki-logo-negro.svg` / `-blanco.svg`: monocromos.
  - `dondeki-logotipo-*.svg`: solo la palabra.
  - `dondeki-isotipo*.svg`: solo la D con tienda.
  - `dondeki-icono-app-{oscuro,claro}.svg`: icono con fondo (esquinas redondeadas); `dondeki-icono-pwa.svg`: fondo a sangre.
- `brand-tokens.json`: tokens estructurados de la guía.

## Paleta
| Token | Hex | Uso |
|---|---|---|
| lime | `#84CC16` | Acción primaria, selección, punto de marca (texto encima: grafito) |
| forest | `#14532D` | Estructura, foco visible, chips activos |
| yellow | `#FDE68A` | Toldo del isotipo, énfasis puntual |
| ink | `#18181B` | Texto principal |
| white | `#FFFFFF` | Fondo y tarjetas |
| canvas | `#FAFAF9` | Fondo alterno |
| line | `#E4E4E7` | Bordes |

## Tipografía
Poppins 500/600 (títulos y marca) e Inter 400/500/600 (interfaz). **Estado:** la app todavía usa DM Sans; pasar a Poppins + Inter requiere agregar `@fontsource/poppins` y `@fontsource-variable/inter`.

## Reglas
1. Fondo claro → `logo-principal`; fondo oscuro/bosque → `logo-invertido`; espacios reducidos → `isotipo`.
2. No deformar, recolorear ni agregar sombras o degradados.
3. El lima no se usa como texto pequeño sobre blanco; sobre lima, texto grafito.
4. Escribir siempre `dondeki.` en minúsculas, con punto final.
