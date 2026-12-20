# RRHH-1 — Reporte mensual de asistencia en el formato oficial de RRHH

Reemplaza el llenado manual del formato «Control de Asistencia» (`NOVIEMBRE_RRHH_.xlsx`)
por un reporte generado desde los registros QR. **El sistema resuelve solo los códigos;
las personas solo revisan las excepciones.**

## Flujo

```
 día 1 de cada mes (cron)            responsable de la dependencia              jefe (firma)
┌──────────────────────────┐   ┌─────────────────────────────────────┐   ┌───────────────────────────┐
│ Genera borradores de      │   │ Revisa SOLO las excepciones         │   │ Autoriza → se BLOQUEA     │
│ todas las sedes/programas │──▶│ (confirma o corrige el código)      │──▶│ y se sella con SHA-256    │
│ api/rrhh-cron.js          │   │ Descarga el Excel                   │   │ Marca enviado / confirmado│
└──────────────────────────┘   └─────────────────────────────────────┘   └───────────────────────────┘
 BORRADOR → EN_REVISION ───────────────────────────▶ LISTO ──▶ AUTORIZADO ──▶ ENVIADO ──▶ CONFIRMADO
```

El cron **nunca autoriza ni envía**: el instructivo exige firma del jefe, y una vez
autorizado el reporte es inmutable («una vez consignadas las asistencias, estas no podrán
ser modificadas»). No hay transición hacia atrás desde `AUTORIZADO`; corregir uno requiere
intervención directa en la base de datos con service role y debería quedar registrado.

## Cómo se decide cada código (`src/utils/rrhh/resolverCodigos.js`)

Orden de prioridad por persona y día hábil (lun–vie):

| # | Situación | Código | ¿Va a revisión? |
|---|---|---|---|
| 1 | Feriado del calendario (`feriados_rrhh`) | 09–11, 13–18 | No (sí si hay escaneo: ¿trabajo extra 19?) |
| 2 | Novedad registrada (`novedades_rrhh`) | 06, 07, 08, 12, 19, 20, 21, 22 | No (sí si hay escaneo contradictorio) |
| 3 | Sin clases y sin escaneo | *(en blanco)* | No |
| 3b | Con clases, sin entrada, **y nadie de la sede escaneó ese día** (sin cobertura) | *(en blanco)* + aviso | No — ver «Cobertura» |
| 3c | Docente **sin cédula** | *(fila en blanco)* + aviso | No — ver «Cobertura» |
| 4 | Con clases, sin entrada, **habiendo cobertura** ese día | **05** | **Sí** |
| 5 | Entrada tras terminar las clases | **05** | **Sí** |
| 6 | Entrada > inicio 1ª clase + tolerancia | **02** (01 si hay novedad 01) | **Sí** si es 02 |
| 7 | Salida < fin última clase − tolerancia | **04** (03 si hay novedad 03) | **Sí** si es 04 |
| 8 | Tarde **y** salida anticipada | 02/01 + aviso | **Sí** (el formato admite un código por día) |
| 9 | Sin registro de salida | N provisional | **Sí** |
| 10 | Todo en orden | **N** | No |

Tolerancias por defecto: 10 min de entrada y 10 min de salida (`PARAMETROS_POR_DEFECTO`);
quedan guardadas en `reportes_rrhh.parametros` para auditoría. **Nunca se inventa una «N»
sin evidencia**: un día sin clases ni escaneo queda en blanco.

Los códigos que perjudican a la persona (02, 04, 05) siempre pasan por una persona antes
de autorizar.

### Cobertura: «no hay datos» no es «nadie vino»

Auditado con datos reales (noviembre 2026): no existía **ni un registro QR** en el mes y la
primera versión generó 748 inasistencias falsas. Regla actual: si en un día hábil **nadie** de la
sede escaneó, el QR no operó (o se suspendieron las clases) y el sistema **no infiere ausencias**:
deja las celdas en blanco y lo avisa. Con cobertura parcial (alguien escaneó, otros no), quien no
escaneó sí es `05` y va a revisión.

Los avisos (`reportes_rrhh.advertencias`) se muestran en la pantalla y en la hoja `VERIFICACION`:

- días hábiles sin ningún registro QR (excluye feriados);
- docentes **sin cédula** (no pueden marcar por QR; aparecen marcados «SIN C.I.» con la clave
  interna `SIN-CI-<id>` y la fila en blanco, en vez de omitirse);
- registros QR con una **cédula que no es de ningún docente** (típico error de tecleo: esa persona
  figuraría ausente aunque haya venido).

**Sugerencia de cédula (0108).** Escanear el QR **no** completa la ficha del docente (lo tecleado es
autodeclarado y puede tener errores), así que una ficha creada desde el horario sigue sin cédula
hasta que alguien la vincule en **Docentes → ficha del docente → Cédula**. Para ahorrar esa búsqueda,
el aviso propone la cédula cuando los registros QR de esa sede ya la contienen:
`Yerlyn Acurero → sugerida 15849407 (3 registros QR)`. Solo se sugiere si el nombre coincide
exactamente (sin mayúsculas ni espacios, igual que `docentes_con_cedula`), **todos** esos registros
usan la misma cédula y esa cédula no pertenece a otro docente. Nunca se vincula sola.

**Autorizar con avisos exige reconocimiento explícito** (`reconoce_advertencias`); queda registrado
quién y cuándo, también en la auditoría. Las cédulas se comparan normalizadas (`V-12.345.678` =
`12345678`).

## Personal administrativo (segundo archivo, migración 0109)

RRHH recibe **dos archivos**: uno de docentes y otro de personal administrativo. En la pantalla «Reporte RRHH»
el selector **Docentes / Administrativos** elige cuál se genera; el Excel de cada uno se llama
`ASISTENCIA_RRHH_DOCENTES_…` / `ASISTENCIA_RRHH_ADMINISTRATIVOS_…`. El cron del día 1 genera ambos.

**Quién y cuándo.** El personal se registra en la pestaña **Personal administrativo** (cédula, cargo, condición,
programa o dependencia) y su horario se define **una vez por trimestre** con una cuadrícula: por persona y día,
bloque **Matutino 07:30–13:00** y/o **Vespertino 13:00–17:30** (en pantalla se muestran en 12 horas: *7:30 a. m.–1:00 p. m.*
y *1:00 p. m.–5:30 p. m.*; los datos siguen en 24 h). Cada toque se guarda al instante y hay «copiar del
trimestre anterior». Los permisos son los de docentes: `puedeEditarDocentes` (personal) y `puedeEditarHorarios`
(horarios); ver el reporte usa `puedeVerReporteRRHH`.

**Cédula del personal administrativo (migración 0111).** Se guarda en el formato canónico del sistema, **solo dígitos de
6 a 9** (`V-12.345.678` y `E-12345678` quedan `12345678`), igual que en `docentes` y que el escaneo QR, que siempre envía
solo dígitos. Una cédula con letra jamás cruzaba con el escaneo y dejaba a la persona con el mes completo en `05`.
Un trigger lo refuerza en la base (también para SQL directo). Activar o desactivar a una persona no vuelve a validar
su cédula.

**Entre trimestres (migración 0112).** El personal administrativo sigue laborando cuando termina el trimestre de clases,
así que su horario no se corta con él:
- **Qué horario rige en una fecha:** el del trimestre que la cubre o, entre trimestres (vacaciones, trimestre ya cerrado
  y el siguiente sin empezar), el del **último trimestre iniciado**. Por eso diciembre (después del 11/12) y enero se
  evalúan con el horario de 3-2026.
- **Trimestre nuevo sin horario definido:** a cada persona le rige el último horario que sí tenía, y el reporte lo
  señala como aviso («N personas con el horario de un trimestre anterior…», también en la hoja de verificación del
  Excel). Es solo informativo; se resuelve definiendo su horario en «Personal administrativo» (o «Copiar de otro
  trimestre») y pulsando «Regenerar». Quien nunca tuvo horario sigue saliendo «SIN HORARIO».
- **Choques con clases:** se detectan dentro de cada trimestre, con el horario definido en él; el horario heredado no
  se cruza con las clases del trimestre nuevo hasta que se defina (o se copie) para ese trimestre.
- **Docentes:** sin cambios; fuera de trimestre no hay clases que evaluar.

**QR fuera del trimestre de clases.** Iniciar sesión QR ya no se bloquea cuando hoy no cae en un trimestre activo
(ASIST-2 solo avisaba y bloqueaba en pantalla; el servidor nunca exigió trimestre). El panel muestra un aviso
informativo y la sesión se abre igual, para que el personal administrativo marque entrada y salida.

**Reglas del archivo administrativo** (mismo resolvedor de códigos que docentes):

| Situación | Código |
|---|---|
| Día con bloque y entrada/salida dentro de la tolerancia (10 min) | `N` |
| Llega después del inicio del primer bloque + tolerancia | `02` (a revisar) |
| Sale antes del fin del último bloque − tolerancia | `04` (a revisar) |
| Día con bloque, sin entrada, **habiendo cobertura** ese día | `05` (a revisar) |
| Día **sin** bloque administrativo | en blanco (aunque haya escaneado: puede haber venido por sus clases; nunca se inventa una `N`) |
| Feriado / novedad (vacaciones, reposo, permiso…) | igual que en docentes |
| Persona sin ningún bloque en el período | fila en blanco + aviso «sin horario» (exige reconocimiento al autorizar) |

La columna HORARIO del formato sale de los bloques: `MATUTINO`, `VESPERTINO` o `MATUTINO Y VESPERTINO`.

**Persona con doble rol (administrativa y docente).** Se identifica por la **misma cédula** y aparece en **ambos**
archivos. Cada archivo se evalúa contra *sus* bloques con el **mismo par entrada/salida del día**: la base solo
admite una ENTRADA y una SALIDA por persona, día y sede, así que quien combina oficina y clases marca **al empezar y
al terminar su jornada**, sin marcas al mediodía. Una SALIDA marcada a mediodía cuenta como salida anticipada en el
archivo de docentes (queda a revisión). Las **novedades** tienen un *ámbito* (`TODOS`, `DOCENTE`, `ADMINISTRATIVO`):
un reposo médico aplica a ambos; «faltó a clases pero cumplió su horario administrativo» aplica solo a docentes.
En «Feriados y novedades» el selector **Persona** lista docentes y personal administrativo activo (quien tiene doble rol
sale una vez) y el campo **Aplica a** elige el ámbito (por defecto, todos los reportes). Para ver al personal
administrativo basta cualquiera de estos permisos: `puedeEditarDocentes`, `puedeEditarHorarios`, `puedeVerReporteRRHH` o
`puedeGestionarNovedadesRRHH`.

**Choques** (bloque administrativo vs. clase de la misma persona): **solo advertencia**, nunca bloquean. Se avisan al
definir el horario (en vivo, con los minutos de solape) y en los dos reportes. Tocarse en el borde (clase a las 13:00
tras un matutino que termina a las 13:00) no es choque. Un choque puede aparecer más tarde si una clase se reprograma
a mitad de trimestre; por eso también se revisa al generar el reporte.

## Avisos de dispositivo del escaneo QR (migración 0116)

Una cédula no es un secreto, así que el QR no puede impedir que alguien marque por otra persona. Lo que sí hace es
**detectarlo**: cada registro guarda un aviso (`asistencias_diarias.alerta_dispositivo`) y la pestaña
**Excepciones** los lista bajo la tabla de excepciones, también cuando el reporte del mes aún no se ha generado.

| Aviso | Cuándo sale | Qué hacer |
|---|---|---|
| Dispositivo compartido | Ese teléfono ya se usó antes con **otra** cédula | El más relevante: confirmar con las personas implicadas |
| Dispositivo nuevo | La cédula ya había marcado desde otros teléfonos y este es distinto | Suele ser un cambio de teléfono; sale una sola vez por dispositivo |
| Sin huella | El registro llegó sin huella de dispositivo | Revisar si la pantalla de escaneo o la cola sin conexión la omite |

**Cómo se identifica un dispositivo.** La huella mezcla datos genéricos del navegador (modelo, pantalla, idioma…) con un
identificador aleatorio que se crea una sola vez en cada navegador (`pnf_device_id` en `localStorage`). Sin ese
identificador, dos teléfonos del mismo modelo darían la misma huella y habría bloqueos y avisos falsos. Consecuencia
buscada: borrar los datos del navegador, usar modo privado u otro navegador cuenta como «dispositivo nuevo». Si el
navegador no deja guardarlo, se usa solo la parte genérica (más propensa a coincidencias). Las huellas anteriores a este
cambio no coinciden con las nuevas: cada persona con registros previos saldrá una vez como «dispositivo nuevo».

Son **informativos**: no cambian ningún código del reporte ni impiden autorizarlo. Dentro de una misma sesión QR ya
se rechaza que un mismo teléfono registre a dos cédulas distintas (`DEVICE_DUPLICADO`). La lectura exige
`puedeVerReporteRRHH`, acceso a la sede y visibilidad del programa (RPC `rrhh_alertas_dispositivo`). Las sesiones QR
vencidas se cierran solas cada 15 minutos (tarea `cerrar-qr-vencidos`).

## Lista de verificación para activar el QR

El escaneo QR está en modo prueba, a la espera de aprobación. Hasta que se active no hay registros, y eso es
lo esperado: los reportes salen en blanco (el sistema no infiere asistencia sin datos) y el cron no genera
meses sin registros. Antes de abrirlo a todos:

1. **Cédulas.** Todo docente con clase debe tener su cédula en la ficha (Docentes → ficha → Cédula; el aviso del
   reporte propone la que ya usó al escanear). Quien escanee sin ficha aparece como «cédula desconocida».
   Quitar del horario lo que no es una persona (p. ej. «Coordinación de deporte y/o cultura»).
2. **Personal administrativo.** Registrado con su cédula y con horario definido (pestaña «Personal administrativo»).
   El escaneo lo reconoce por su nombre registrado (0113), aunque no sea docente. Quien está inactivo no se reconoce.
3. **Aviso a quien tiene doble rol.** Solo se admite **una entrada y una salida por persona y día**: deben marcar al
   empezar y al terminar la jornada, **sin marcar al mediodía** (una salida a las 13:00 se ve como salida
   anticipada en el archivo de docentes).
4. **Feriados.** Contrastar `feriados_rrhh` con el calendario oficial de la universidad; los propios (códigos 12, 13,
   15, 16, 17, 18) se cargan en «Feriados y novedades».
5. **Despliegue.** `CRON_SECRET` definido en Vercel (sin él el cron no corre) y migraciones 0105 a 0116 aplicadas.
6. **Datos de prueba.** Los registros y sesiones QR de prueba no afectan a los meses nuevos, pero ensucian los
   antiguos; borrarlos antes de abrir es opcional.
7. **Piloto.** Una semana con unas 5 personas (incluida una con doble rol) y comparar el archivo generado con el que
   se llenaría a mano, antes de abrirlo a todo el personal.

## Verificación manual

- El Excel trae **fórmulas vivas** (`COUNTIF`) en la leyenda y en `ESTADISTICAS`: se corrige
  una celda de día y todo se recalcula.
- Cada celda de día tiene lista desplegable: solo acepta `N` y `01`–`22`.
- Celda **amarilla** = pendiente (con nota del motivo); **celeste** = revisada a mano.
- Hoja `VERIFICACION`: bandeja de excepciones con motivo, quién revisó y cuándo; **anexos
  requeridos** por el instructivo (05 → oficio, 06 → soporte, 20 → reposo) con casilla de
  entrega; parámetros usados; huella SHA-256.
- La huella la calcula el **servidor** al autorizar (`cédula|fecha|código`, líneas ordenadas,
  `COLLATE "C"`) y se imprime al pie de cada hoja `RESUMEN`. `src/utils/rrhh/huella.js`
  calcula lo mismo en el cliente; se probó que coinciden bit a bit.

## Piezas

| Pieza | Dónde |
|---|---|
| Catálogo de códigos (textos idénticos al formato) | `src/utils/rrhh/codigos.js` |
| Reglas automáticas | `src/utils/rrhh/resolverCodigos.js` |
| Estadísticas (referencias corregidas) | `src/utils/rrhh/estadisticas.js` |
| Libro Excel (4 hojas; **todo el personal en una sola hoja RESUMEN**) | `src/utils/rrhh/libroRRHH.js`, `construirLibro.js` |
| Migraciones (tablas, RLS, RPC, feriados 2026–2027 · correcciones de auditoría · personal administrativo) | `docs/supabase/migrations/0105_*.sql` a `0113_*.sql` (0107: un mes sin datos no queda LISTO ni lo genera el cron; 0108: sugerencia de cédula; 0109: personal administrativo; 0110: cédula de docentes y asistencias en solo dígitos; 0111: lo mismo para personal administrativo, lectura para quien gestiona novedades y `search_path` fijo; 0112: el horario administrativo rige entre trimestres; 0113: el escaneo QR reconoce al personal administrativo y el aviso «sin vincular» ya no lo trata como docente sin ficha) |
| UI | `src/components/asistencias/ReporteRRHH/` — pestaña «Reporte RRHH» |
| Cron | `api/rrhh-cron.js` + `vercel.json` (`0 10 1 * *` = 06:00 hora de Venezuela) |

## Permisos nuevos (asignar en Usuarios → Roles; la migración los da al rol `admin`)

- `puedeVerReporteRRHH` — generar y revisar excepciones.
- `puedeAutorizarReporteRRHH` — autorizar, marcar enviado, confirmar.
- `puedeGestionarNovedadesRRHH` — feriados y novedades.

Un usuario restringido a un programa no puede generar ni ver el reporte de «todos los
programas» ni el de otro programa (verificado contra `usuario_puede_ver_programa`).

## Puesta en marcha

1. Aplicar en orden las migraciones `0105` a `0113` de `docs/supabase/migrations/` (0106 a 0113 son compatibles hacia atrás: el cliente anterior sigue funcionando).
2. En Vercel → Environment Variables (Production): definir `CRON_SECRET` (`openssl rand -hex 32`).
   Sin él, `/api/rrhh-cron` se niega a correr. Vercel Cron lo envía solo como `Bearer`.
3. Desplegar. Para repetir un mes a mano:
   `curl -H "Authorization: Bearer $CRON_SECRET" "https://<dominio>/api/rrhh-cron?anio=2026&mes=11"`.
4. Completar cargo y condición (ORDINARIO/CONTRATADO) de cada docente en Horarios → Docentes
   (lápiz junto a «Cargo / Condición», igual que la cédula): el formato los
   pide; si faltan, el reporte usa «DOCENTE» y deja CONDICIÓN en blanco.
5. **Verificar `feriados_rrhh`** contra el calendario oficial de la universidad. La semilla
   son los feriados nacionales (LOTTT art. 184) y La Chinita; los propios de la UNERMB
   (códigos 12, 13, 15, 16, 17, 18) se cargan desde «Feriados y novedades».

## Decisiones y límites conocidos

- **Alcance.** Dos archivos independientes (docentes y administrativos); ver «Personal administrativo».
- Las asistencias **no se filtran por programa** (un escaneo en otro PNF cuenta como presente);
  los horarios sí.
- Un día con feriado muestra el código del feriado **para todos**, tengan o no clases ese día.
- **Una sola hoja `RESUMEN`** con todo el personal (la tabla crece; leyenda, observaciones y firmas
  van juntas en la última página y la cabecera se repite en cada página impresa).
- Una persona que aparece en el horario sin ser persona (p. ej. «Coordinación de deporte y/o
  cultura») sale en el aviso de «sin cédula»: hay que quitarla del horario, el sistema no puede
  distinguirla.
- Metodología de ausentismo = la del formato original (`horas / horas laborables`, jornada
  de 7 h editable). Ver «Diferencias con el archivo original» abajo.

## Diferencias con el archivo original (errores que NO se replican)

| Original | Este sistema |
|---|---|
| «Inasistencia injustificada» contaba el código **04** (`COUNTIF(...,"04")` en D34) | Cuenta el **05** |
| Estadísticas leían `J:AC` y dejaban fuera el último día del mes (`AD`, lunes 30) | Rango completo del mes |
| El contador de la fila del código 22 (`AA37`) contaba el **21**: los permisos no remunerados salían en 0 | Cada código cuenta el suyo |
| `ESTADISTICAS` con `#REF!` en las filas 17–30 | Sin referencias rotas |
| Feriado, carnaval y semana santa escritos a mano (1, 0, 5) | Calculados desde el calendario |
| Celda con código `M` (no existe) | Lista desplegable: solo códigos válidos |
| `ESTADISTICAS` oculta; 21 y 22 sin columna | Visible, con las 23 columnas |
| Cédulas con formatos mezclados (`30,828,596` y `27470818`) | Un solo formato |
| Sin campo PERIODO en el encabezado pese a que el instructivo lo pide a docentes | «AÑO / PERIODO» |
