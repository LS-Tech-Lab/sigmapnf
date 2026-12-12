# Dirección visual de SIGMA PNF (v3)

Esta versión **reemplaza** las dos anteriores ("Tinta y papel": fondo crema, títulos en serif, acento bronce, etiquetas en mayúsculas, retícula decorativa). Esa combinación es la que produce casi cualquier diseño genérico "institucional", no una decisión de este proyecto. Se retiró entera.

## Para quién y para qué
Coordinadores y docentes de los PNF de UNERMB que consultan horarios y pasan lista con QR, muchas veces desde el teléfono y con prisa. El sistema debe responder primero "¿qué pasa hoy?" y nunca hacer dudar en qué módulo se está.

## Decisiones
1. **El color indica el lugar.** Cada módulo tiene su propio acento: Horarios ultramar, Asistencias petróleo, Administración ciruela. `useModuloTema` marca `<html data-modulo="…">` y `index.css` redefine la rampa `--brand-*`; botones, foco, enlaces, ítem activo y paneles cambian juntos sin tocar componentes. Verde y rojo quedan reservados a correcto/presente y error/ausente. Los colores de trayecto son identidad fija y no cambian con el módulo.
2. **Una sola familia tipográfica: Atkinson Hyperlegible Next**, local (8 archivos `.woff2`, licencia OFL incluida). Diseñada para distinguir caracteres parecidos (1/l/I, 0/O), justo lo que aparece en horas, secciones como 4511121 y trayectos como 1-1. Tiene cifras tabulares.
3. **Sin etiquetas en mayúsculas.** Encabezados de tabla, títulos de grupo y etiquetas van en minúscula con jerarquía por tamaño, peso y color (mínimo 12 px en etiquetas). Se conservan las mayúsculas solo en la planilla impresa.
4. **Sin decoración que no informe.** Fuera la retícula de fondo, la regla bronce y las sombras difusas; quedan superficies planas con filete y estados visibles con texto, no solo con color.
5. **El inicio es operativo.** El Resumen abre con el panel "Hoy" (clases en curso, por empezar y terminadas, en hora de Venezuela) y los conflictos pendientes arriba; las estadísticas pasan debajo.

## Paleta base
Tinta `#0f1a2b` · lienzo `#f1f3f7` · hoja `#ffffff` · filete `#dde2ea` · ultramar `#2a45c0` · petróleo `#0b6e86` · ciruela `#7b3f98`. Rampas completas en `index.css` (`:root` y `[data-modulo]`).

## Contraste (calculado)
Texto primario/lienzo 15.7:1, secundario 8.2:1, terciario 5.6:1. Acento 500 sobre blanco: ultramar 7.8:1, petróleo 5.9:1, ciruela 7.0:1. Acento 600 sobre su tinte: ≥ 7.3:1. Texto atenuado sobre tinta: 6.3:1. Trayectos: todos ≥ 4.5:1. Sin pares texto/fondo bajo 4.5:1 en los CSS ni en las superficies oscuras (selector, QR, cabecera de carga, banners).

## Pendiente (requiere navegador)
- Revisar en pantalla y regenerar snapshots: `npm run test:visual:update`.
- Atkinson es algo más ancha que Inter: confirmar que no recorta etiquetas en el sidebar colapsado ni en tablas densas.
- Borrar las fuentes que ya no se usan: `public/fonts/inter-*.woff2` y, si se aplicó la versión anterior, `public/fonts/source-serif-4-*.woff2` y `LICENSE-source-serif-4.txt`.

## Modo oscuro
Opcional (Claro por defecto) desde el menú de usuario → *Apariencia*. Superficies `#0b1220` / `#141c2b`, texto `#e8edf6`, y la misma lógica de color por módulo con rampas más claras. Todas las parejas texto/fondo se calcularon con contraste ≥ 4,5:1. Arquitectura, reglas de CSS y verificación en `docs/MODO_OSCURO.md`.
