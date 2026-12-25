# Auditoría UX/UI — diciembre de 2026

Revisión de la interfaz con 15 principios de UX (Tesler, carga cognitiva, proximidad, pico y final, Pareto,
similitud, divulgación progresiva, estética y usabilidad, posición serial, reconocer vs. recordar, Parkinson,
región común, defecto, paradoja del usuario activo y conexión uniforme), contra el repo real (`63266a8`).
Los IDs `UX-67`–`UX-75` están registrados en `AUDITORIA_INDICE.md`.

**Método.** Cada hallazgo se verificó leyendo el código (no solo buscando patrones). Una primera pasada
automática señaló cuatro problemas que **no existían** y se descartaron (ver «Descartados»).

## Supuestos

| | |
|---|---|
| Producto | SIGMA PNF: horarios, asistencia por QR, reporte RRHH y administración (UNERMB) |
| Público | Docentes y personal (público, móvil, ocasional) · coordinadores, secretarios y RRHH (escritorio, recurrente) |
| Plataforma | Web SPA instalable (PWA), modo oscuro, cola sin conexión |
| Restricciones | CSP `style-src 'self'` (sin estilos inline), todo en español, un solo desarrollador |
| Pregunta abierta | ¿RRHH usa el reporte desde el celular? Si sí, sube la prioridad de `UX-74` |

## Flujos y prioridad (Pareto)

1. **Escanear y marcar asistencia** — todos, a diario, en móvil. El flujo que más importa.
2. **Revisar y autorizar el reporte RRHH** — mensual, con consecuencias irreversibles.
3. **Consultar y editar horarios** — frecuente, casi siempre en escritorio.

## Lo que ya estaba bien

| Principio | Evidencia |
|---|---|
| Reconocer vs. recordar · defecto | El escaneo recuerda nombre y cédula; se confirma con un toque (`PasoRegistro.jsx`). **Corrección:** esto solo ocurría sin conexión; con conexión la validación del token fallaba siempre y se mostraba el formulario (`UX-76`, resuelto con la migración `0118`) |
| Pico y final | Pantalla de éxito con tarjeta de confirmación y horario del día |
| Estética y usabilidad | Controles principales del escaneo con 18–22 px de relleno y letra ≥17 px (el iPhone no amplía la pantalla) |
| Accesibilidad | Foco visible global (`index.css`, `input:focus-visible` gana en especificidad a los `outline: none` de clase); `Campo.jsx` enlaza etiqueta, error y ayuda; login con etiquetas y `autoComplete`; 13 diálogos con rol y 23 regiones `aria-live` |
| Divulgación progresiva · offline | Insignia de pendientes sin conexión, aviso de instalación en iOS, editor de celda fijo abajo en el reporte |
| Región común · similitud | Tarjetas de datos guardados y de éxito; tipo de reporte como grupo segmentado |

## Hallazgos

| ID | Impacto | Esfuerzo | Hallazgo | Principios | Estado |
|---|---|---|---|---|---|
| `UX-67` (H1) | Alto | Bajo | «No soy yo — usar otros datos», «Cambiar tipo de registro» y «Registrar otra marca» eran enlaces de 12–13 px sin relleno (~16 px de alto). «No soy yo» es la salida cuando el teléfono guardó los datos de otra persona. | Carga cognitiva, similitud, objetivos táctiles | ✅ |
| `UX-68` (H2) | Alto | Bajo | El resultado del registro (éxito o error) no se anunciaba: sin `aria-live` ni foco. Un lector de pantalla no sabía si se marcó. | Pico y final, accesibilidad | ✅ |
| `UX-69` (H3) | Alto | Bajo | «Autorizar» (irreversible: bloquea el reporte) usaba `window.confirm` con un texto largo, aunque `ConfirmModal` ya existe. | Pico y final, similitud, consentimiento | ✅ |
| `UX-70` (H4) | Medio | Bajo | La cédula se pedía como «V-12345678» con teclado de texto, pero el sistema descarta letras y guion y valida solo 6–9 dígitos; el propio mensaje de error ya decía «ingresa solo los números». | Tesler, Parkinson | ✅ |
| `UX-71` (H6) | Medio | Bajo | Las listas de Docentes, Materias, Secciones e Historial eran `<div onClick>` sin rol ni teclado: no se podían seleccionar sin ratón. | Accesibilidad, similitud | ✅ |
| `UX-76` (hallazgo posterior) | Alto | Bajo | La validación del token QR consultaba `qr_sessions` con una columna inexistente (`activo`) y sin permiso de lectura para `anon`: con conexión nunca se mostraba la pantalla de confirmar con un toque. Se descubrió al verificar la CI, no en la lectura de código de esta auditoría. | Pareto, defecto, reconocer vs. recordar | ✅ |
| `UX-72` (H5) | Medio | Medio | Cada marca exige elegir Entrada o Salida sin sugerencia; elegir Salida sin entrada produce un error evitable. Propuesta: recordar en `localStorage` la última marca del día y destacar la probable. | Pareto, defecto, Tesler | ✅ |
| `UX-73` (H7+H8) | Bajo | Bajo | Filtros de auditoría e historial solo con placeholder (sin etiqueta persistente) y un botón solo-icono sin nombre accesible en `HorariosSidebar.jsx`. | Reconocer vs. recordar | ✅ |
| `UX-74` (H9) | Bajo | Medio | El reporte RRHH tiene una columna fija de 200 px y ningún `@media`: usable por desplazamiento, incómodo en celular. | Región común, móvil | ✅ |
| `UX-75` (H10) | Bajo | Bajo | Algunos errores son genéricos («Error al guardar.») pese a existir `mensajeAmigable`, y `PlanillaImprimibleBase` usa `alert()` cuando se bloquea la ventana emergente. | Pico y final | ✅ |

### Qué se cambió

- **`UX-67`** — `DocenteScan.css`: `min-height: 44px`, relleno `10px 14px` y letra de 14 px en `.scan-link-btn`, `.scan-corregir-btn`, `.scan-cambiar-datos-btn` y `.scan-tipo-link-sm`.
- **`UX-68`** — `PasoRegistro.jsx`: `TituloResultado` recibe el foco al montarse (`tabIndex={-1}`), en éxito, error y «escanea de nuevo».
- **`UX-69`** — `ConfirmModal` acepta `children` (compatible hacia atrás). El reporte abre el modal con título «¿Autorizar este reporte?», la lista de avisos (`utils/rrhh/avisos.js`) y el botón destructivo «Autorizar y bloquear». Cancelar tiene el foco inicial. Los avisos ya no se enumeran en cero.
- **`UX-70`** — `inputMode="numeric"`, placeholder `12345678` y ayuda «Solo números, sin puntos ni letras». Lo pegado con prefijo («V-12345678») sigue funcionando: se normaliza a dígitos.
- **`UX-71`** — `utils/teclado.js` (`propsBoton`): rol de botón, foco por Tab, Enter y Espacio, sin interceptar teclas de controles anidados. `aria-current` en las listas de selección y `aria-expanded` en la cabecera del historial.

- **`UX-72`** — `sugerirTipo` (`cedula.js`): si hoy ya se registró una entrada desde este teléfono, «Marcar Salida» pasa a ser el botón principal y va primero, con la explicación; en cualquier otro caso, la entrada. El tipo se guarda junto a los datos del dispositivo (`ultimoTipo`) y solo tras un registro exitoso. Las dos opciones siguen siempre disponibles.
- **`UX-73`** — nombre accesible en todos los controles señalados (filtros de auditoría y sesiones, búsqueda del historial, comparador, modal de trimestre, botón de volver al trimestre activo) y una guarda que analiza el JSX con el parser de eslint.
- **`UX-74`** — `@media (max-width: 640px)` en `ReporteRRHH/index.css`: columna de nombres de 200 a 112 px con salto de línea, celdas de 32 px, botones del editor de 44 px, editor con área segura inferior.
- **`UX-75`** — `mensajeErrorFormulario` y aviso de impresión en pantalla. **Corrección a esta auditoría:** el hallazgo H10 estaba sobrestimado; casi todos los textos «genéricos» son respaldos de `mensajeAmigable` que ya nombran la acción. Lo real eran dos puntos: `ModalUsuario` mostraba `e.message` crudo (en inglés si la red caía) y el `alert()` bloqueante al imprimir.

## Descartados (falsos positivos verificados)

- **`outline: none` sin sustituto** — la regla global `input:focus-visible` tiene mayor especificidad que los selectores de clase y gana.
- **Imágenes sin `alt`** — las dos instancias tienen `alt`.
- **Login sin `autoComplete`** — lo tiene; la búsqueda solo miraba la misma línea.
- **Campos de novedades sin etiqueta** — están envueltos en `<label>`.

## Checklist de aceptación

- [x] Todo control táctil de la pantalla de escaneo mide ≥44 px de alto (`PasoRegistro.test.jsx` lo verifica sobre el CSS).
- [x] El resultado del registro recibe el foco (tests de éxito, error y reescaneo).
- [x] Autorizar un reporte requiere el modal; `window.confirm` ya no se usa (`index.autorizar.test.jsx`).
- [x] La cédula usa teclado numérico y acepta pegar con prefijo.
- [x] Docentes, materias, secciones e historial se operan con Tab, Enter y Espacio.
- [ ] Ver el reporte RRHH en un teléfono real (`UX-74` está verificado por contrato sobre el CSS, no por captura)
- [ ] Prueba manual con lector de pantalla (VoiceOver/TalkBack) en un teléfono real: el resultado se lee solo.
- [ ] Prueba con 3–5 docentes escaneando en su propio teléfono.
- [ ] Una revisión mensual de RRHH con una persona real.

## Riesgos y trade-offs

- **Foco automático al resultado.** En lectores de pantalla es lo correcto; para quien ve, el desplazamiento es mínimo porque el título ya está arriba. El anillo de foco no se muestra (`.scan-result-title:focus`) porque no es un control.
- **Controles más grandes en el escaneo.** Aumentan la altura de la pantalla unos 60 px en total; compensado por quitar márgenes que ahora aporta el relleno.
- **Cédula numérica.** Quien quiera escribir «V-» ya no tiene la tecla en el teclado numérico; no se pierde nada porque el sistema nunca usó la letra.
- **`aria-current` vs `aria-selected`.** Las listas no son `listbox`; `aria-current` es el atributo adecuado para «elemento actual» en una lista de navegación maestro-detalle.

## Pruebas

Lint 0 errores · 985/985 tests (96 archivos; +42 tests y +8 archivos respecto a la base) · build OK · `npm audit --omit=dev --audit-level=high` sin hallazgos altos. Los tests nuevos fallan contra el código original (21 de 26 en la comprobación de mutación; los 5 restantes son de no regresión).
