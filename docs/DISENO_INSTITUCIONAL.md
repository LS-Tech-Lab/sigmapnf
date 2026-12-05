# Lenguaje visual institucional — "Tinta y papel" (v2)

Rediseño de la capa visual de SIGMA PNF. Solo CSS, tokens y metadatos: no se tocó ningún `.jsx`/`.js`, por lo que la lógica y los tests no cambian.

## Principios
1. **Papel y tinta, no dashboard genérico.** Superficies de papel cálido (`--color-background-tertiary`), tarjetas blancas con filete de 1 px, sin sombras difusas. Texto en tinta (`--color-text-primary`).
2. **Un solo acento institucional.** Bronce (`--color-accent`) como detalle de membrete/sello: borde superior del login, barra del ítem activo del menú, regla bajo el título del selector. Uso escaso a propósito.
3. **Azul tinta para acción e información** (`--brand-500` #1f3f93); el botón primario del login va en tinta.
4. **Forma arquitectónica.** Radios 4/6/10/14 px (antes 6/8/12/16), retícula de cuaderno técnico como textura de fondo en login y selector.
5. **Jerarquía por tipografía, no por color.** Eyebrows en mayúsculas con tracking amplio (`.eyebrow`, títulos de grupo, `th`), cifras tabulares en tablas y tarjetas de datos, encabezados con tracking -0.02em.

## Qué cambió
| Capa | Cambio |
|---|---|
| Tokens (`src/index.css`) | Mismos nombres, valores nuevos: marca, superficies, texto, bordes, semánticos desaturados, escala `--navy-*` (tinta), radios, sombras. Nuevo `--color-on-dark-muted`. |
| Shell | Sidebar claro tipo papel con filete; ítem activo = hoja blanca + barra bronce (sin relleno azul); topbar 56 px sobre papel; menús flotantes claros. |
| Primitivas | `.s-card`, `.s-th`/`.s-td`, `.s-btn` (con `:hover`/`:disabled`; activo = tinta), `.s-input:focus`, `.sc-*` (StatCard). |
| Login / Selector | Papel + retícula + membrete bronce; splash de módulos sobre tinta con hover en tonos claros. |
| Literales heredados | 700+ colores slate/azul Tailwind en 31 `.css` remapeados 1:1 a la paleta nueva (tabla en `patch_diseno.py`, no versionado). |
| PWA | `theme-color` y manifests alineados a `#14181F`. |
| Movimiento | `prefers-reduced-motion` global para transiciones/entradas; los spinners siguen girando. |

## Contraste verificado (WCAG, relación calculada)
Texto primario/papel 15.8:1 · secundario 7.6:1 · terciario 5.4:1 · azul tinta/blanco 9.6:1 · bronce/blanco 5.3:1 · success/sidebar 5.1:1 · danger/sidebar 5.8:1 · blanco/tinta 17.8:1 · `--color-on-dark-muted`/navy-800 6.1:1.

## Fase 2 (completada)
- **Superficies oscuras:** corregido el texto atenuado ilegible en `QRProyeccion` (barra superior, etiqueta del QR), cabecera de `UploadPreviewModal` y banner de actualización PWA; ahora usan `--color-on-dark-muted` / `--brand-400` (≥ 5.3:1 sobre tinta). Texto sobre ámbar en `AdminQRPanel` pasó de blanco (2.2:1) a tinta (8.3:1). Badges de Conflictos, Materias y contador rojo ajustados a ≥ 4.5:1.
- **Trayectos:** `TRAYECTO_COLORS`/`TRAYECTO_BG` (JS) y las 13 clases `.trayecto-*` (CSS) quedaron idénticas entre sí, incluidas las variantes con alfa (`#rrggbbaa`) que el remapeo de la Fase 1 no cubría. El ámbar 3-1 se oscureció (4.2:1 → 5.0:1).
- **JS:** objeto `S` (espejo de `.s-*`), paleta de `recharts` (`CHART_COLORS`), tinta del código QR, colores de iconos de auditoría y de impresión (`public/reporte-print.css`) alineados a la paleta. Los presets de color de rol NO se tocaron: se guardan en la base de datos y sirven de llave.
- **Tipografía:** títulos (`h1`, `h2`) y marca (SIGMA) en Source Serif 4 600/700 local (4 archivos `.woff2`, ~80 KB, licencia OFL incluida); la interfaz sigue en Inter.

## Pendiente (requiere navegador)
- Los snapshots de `tests/visual/__screenshots__` quedan obsoletos: revisar la interfaz y regenerar con `npm run test:visual:update`.
- Revisión visual en pantalla de las superficies QR y de los gráficos (el contraste se verificó por cálculo, no por captura).
