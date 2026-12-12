# Modo oscuro de SIGMA PNF

Opcional y con **"Claro" por defecto**. Se elige en el menú de usuario → *Apariencia* (Claro · Oscuro · Automático). El oscuro **nunca se impone**: con el dispositivo en modo oscuro y sin preferencia guardada, la app sigue en claro. Solo "Oscuro" o "Automático" (que sigue la configuración del dispositivo) lo activan.

> Historia: `UX-13` lo implementó en julio y se revirtió porque dejó menús y reportes rotos en asistencias. La causa era estructural: casi la mitad de los colores estaban escritos a mano (896 literales frente a 1.037 usos de tokens), así que cambiar los tokens dejaba media interfaz clara. Esta versión migró esos colores primero y se verificó con navegador real. Ver `docs/AUDITORIA_INDICE.md` § UX-13.

## Cómo funciona
| Pieza | Archivo | Qué hace |
|---|---|---|
| Lógica | `src/utils/tema.js` | Preferencia (`claro`/`oscuro`/`auto`), resolución a `light`/`dark`, persistencia en `localStorage` (`sigma-tema`), almacén reactivo y seguimiento del dispositivo |
| Hook | `src/hooks/useTema.js` | `{ preferencia, tema, cambiar }` para los componentes |
| Arranque | `public/theme-init.js` | Aplica `<html data-theme>` **antes del primer pintado** (sin destello). Es un archivo aparte porque la CSP no permite scripts en línea. Si cambias el criterio en `tema.js`, cámbialo también aquí |
| Control | `src/app/UserMenu.jsx` | `radiogroup` accesible con flechas del teclado |
| Estilos | `src/index.css` | Tokens claros en `:root`, oscuros en `:root[data-theme="dark"]`, y variantes por módulo `[data-modulo]` |

`data-theme` (claro/oscuro) y `data-modulo` (color por módulo) son independientes: hay 3 módulos × 2 temas = 6 rampas de marca.

## Reglas para escribir CSS
1. **Nunca escribas un color a mano.** Usa un token. Si no existe el que necesitas, añade uno con su valor claro **y** oscuro en `index.css`.
2. **Relleno y texto son tokens distintos.** `--color-danger` es relleno (botón con texto blanco); como texto usa `--color-danger-fg`, y sobre su fondo tintado `--color-danger-text`. Igual para `success`, `warning` y la marca (`--brand-text`, `--brand-text-strong`, `--brand-text-deep`).
3. `#fff` solo vale como **texto sobre un relleno de color**. Para una superficie blanca usa `--color-background-primary`.
4. Un botón "tinta" (fondo oscuro en claro, claro en oscuro) usa `--color-ink-fill`, `--color-ink-fill-hover` y `--color-on-ink`.
5. Series de gráficos: `--chart-2` … `--chart-5` (la 1 es el acento del módulo).
6. Si un elemento debe verse **igual en ambos modos** (superficie de marca oscura, QR, papel), añade su clase a la lista de *contenedores de tema fijo* de `index.css`; dentro de ella los tokens conservan los valores claros.
7. Los `--t-xxxxxx-t|f|b` son colores de uso puntual derivados automáticamente (texto, fondo, borde). Preferible reemplazarlos por un token con nombre cuando el color tenga significado.

## Contenedores de tema fijo
`.module-page`, `.upm-header`, `.qrp-root`, `.full-screen-loading`, `.nav-item .tooltip`, `.eb-root`, `.bs-wrap`, `.sw-update-banner`, `.app-error-screen`, `.pib-table` (hoja de la planilla). El código QR conserva su fondo blanco (necesario para escanearlo).

## Impresión y PDF
`@media print` restablece los tokens claros aunque el tema activo sea oscuro. Los PDF y las ventanas de impresión de reportes son documentos aparte (`public/reporte-print.css`) y no dependen del tema.

## Cómo verificarlo
- Automático (CI): `tests/visual/a11y-oscuro.spec.js` — axe-core con `color-contrast` **activado** sobre login, selector, escaneo y Administración en oscuro, más las pruebas de la preferencia (no se impone, "Automático", persistencia).
- Unitario: `src/utils/tema.test.js`, `src/app/UserMenu.tema.test.jsx`.
- Manual: `localStorage.setItem('sigma-tema', 'oscuro')` y recargar; o el menú de usuario.
- Al cambiar estilos: revisar la pantalla en **ambos** temas y en móvil.

## Límites conocidos
- La hoja de la planilla se muestra blanca dentro de la interfaz oscura (es un documento para imprimir).
- Las pruebas de CI incluyen WebKit solo para las capturas del modo claro; el oscuro se verificó en Chromium.
- Los emojis de roles y los logos de programas son identidad fija y no cambian con el tema.
