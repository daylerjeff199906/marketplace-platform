# AquíYa — Identidad de marca

Antes «dondeki.» (y antes «sumatia»). Misma paleta y mismo sistema geométrico; cambian el nombre y el isotipo.

## Qué hay en esta carpeta
- `svg/`: logos e isotipo en trazados puros (sin fuentes).
  - `aquiya-logo-principal.svg` (fondo claro) y `aquiya-logo-invertido.svg` (fondo oscuro).
  - `aquiya-logo-negro.svg` / `-blanco.svg`: monocromos.
  - `aquiya-logotipo-*.svg`: solo la palabra.
  - `aquiya-isotipo*.svg`: solo el pin con tienda («aquí»).
  - `aquiya-icono-app-{oscuro,claro}.svg`: icono con fondo; `aquiya-icono-pwa.svg`: fondo a sangre.
- `google/`: logo cuadrado para la pantalla de consentimiento de Google (120 y 512 px).
- `aquiya-vista-previa.png`: imagen para compartir (la misma que usa la tienda).
- `brand-tokens.json`: colores, tipografías y medidas.

## Paleta
| Token | Hex | Uso |
|---|---|---|
| lime | `#84CC16` | Acción primaria, selección, acento y punto de marca (texto encima: grafito) |
| forest | `#14532D` | Estructura, foco visible, chips activos, «ya» del logo |
| yellow | `#FDE68A` | Toldo del isotipo, énfasis puntual |
| ink | `#18181B` | Texto principal |
| white | `#FFFFFF` | Fondo y tarjetas |
| canvas | `#FAFAF9` | Fondo alterno |
| line | `#E4E4E7` | Bordes |

## Tipografía
Poppins 500/600 (títulos) e Inter 400/500/600 (interfaz). **Estado:** la app todavía usa DM Sans; pasar a Poppins + Inter requiere agregar `@fontsource/poppins` y `@fontsource-variable/inter`.

## Reglas
1. Fondo claro → `logo-principal`; fondo oscuro/bosque → `logo-invertido`; espacios reducidos → `isotipo`.
2. No deformar, recolorear ni agregar sombras o degradados.
3. El lima no se usa como texto pequeño sobre blanco; sobre lima, texto grafito.
4. En textos se escribe **AquíYa**; el logotipo es `aquíya.` en minúsculas, con punto final. En direcciones y archivos, `aquiya`.
