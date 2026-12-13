// Catálogo único de códigos de identificación del formato "Control de
// Asistencia" de Recursos Humanos (UNERMB). Fuente de verdad compartida
// por: el resolvedor automático, la UI de revisión, el exportador a Excel
// y la función serverless del cron mensual.
//
// Los textos de `nombre` son los de la leyenda del formato oficial
// (hoja RESUMEN, "CÓDIGOS DE INDENTIFICACIÓN") — no se reescriben para que
// el reporte impreso coincida con lo que RRHH espera ver.
//
// `grupo` clasifica cada código para las estadísticas, replicando la
// lógica del formato original:
//   "presencia"      → cuenta como asistencia (N, 01–04)
//   "injustificada"  → ausentismo voluntario (05)
//   "justificada"    → ausentismo involuntario (06–11, 13–18, 20, 12 vacaciones)
//   "extra"          → trabajo extra (19): no es ausencia ni asistencia normal
//   "otro"           → 21, 22 (el formato original no los cuenta en ESTADISTICAS)

export const CODIGO_NORMAL = "N";

export const CODIGOS = [
  { codigo: "N",  nombre: "ASISTENCIA NORMAL",                    grupo: "presencia" },
  { codigo: "01", nombre: "ENTRADA TARDE CON JUSTIFICACIÓN",      grupo: "presencia" },
  { codigo: "02", nombre: "ENTRADA TARDE SIN JUSTIFICACIÓN",      grupo: "presencia" },
  { codigo: "03", nombre: "SALIDA ANTICIPADA CON JUSTIFICACIÓN",  grupo: "presencia" },
  { codigo: "04", nombre: "SALIDA ANTICIPADA SIN JUSTIFICACIÓN",  grupo: "presencia" },
  { codigo: "05", nombre: "INASISTENCIA INJUSTIFICADA",           grupo: "injustificada" },
  { codigo: "06", nombre: "INASISTENCIA JUSTIFICADA",             grupo: "justificada" },
  { codigo: "07", nombre: "TRASLADO A OTRA DEPENDENCIA",          grupo: "justificada" },
  { codigo: "08", nombre: "CURSOS, TALLER, SEMINARIOS, OTROS.",   grupo: "justificada" },
  { codigo: "09", nombre: "DIA FERIADO",                          grupo: "justificada", feriado: true },
  { codigo: "10", nombre: "CARNAVAL",                             grupo: "justificada", feriado: true },
  { codigo: "11", nombre: "SEMANA SANTA",                         grupo: "justificada", feriado: true },
  { codigo: "12", nombre: "VACACIONES",                           grupo: "justificada" },
  { codigo: "13", nombre: "RECESO NAVIDEÑO",                      grupo: "justificada", feriado: true },
  { codigo: "14", nombre: "DIA DEL TRABAJADOR",                   grupo: "justificada", feriado: true },
  { codigo: "15", nombre: "DIA DE LA SECRETARIA",                 grupo: "justificada", feriado: true },
  { codigo: "16", nombre: "TOMA DE LA SEDE",                      grupo: "justificada", feriado: true },
  { codigo: "17", nombre: "DIA DE LA UNERMB",                     grupo: "justificada", feriado: true },
  { codigo: "18", nombre: "DIA DEL EMPLEADO UNIVERSITARIO",       grupo: "justificada", feriado: true },
  { codigo: "19", nombre: "TRABAJO EXTRA",                        grupo: "extra" },
  { codigo: "20", nombre: "REPOSO MÉDICO",                        grupo: "justificada" },
  { codigo: "21", nombre: "OTRAS ACTIVIDADES",                    grupo: "otro" },
  { codigo: "22", nombre: "PERMISO NO REMUNERADO",                grupo: "otro" },
];

export const CODIGOS_VALIDOS = CODIGOS.map(c => c.codigo);
const POR_CODIGO = new Map(CODIGOS.map(c => [c.codigo, c]));

export const esCodigoValido = (c) => POR_CODIGO.has(c);
export const infoCodigo = (c) => POR_CODIGO.get(c) || null;

// Códigos que un feriado del catálogo puede aplicar (los marcados `feriado`).
export const CODIGOS_FERIADO = CODIGOS.filter(c => c.feriado).map(c => c.codigo);

// Códigos que pueden registrarse como "novedad" (justificaciones, reposos,
// vacaciones, permisos…): todo lo que NO se deduce de los escaneos QR ni del
// calendario de feriados. 01 y 03 se incluyen porque una tardanza/salida
// anticipada se "justifica" con una novedad de ese tipo en la fecha.
export const CODIGOS_NOVEDAD = ["01", "03", "06", "07", "08", "12", "19", "20", "21", "22"];

// Códigos "adversos": el sistema los asigna solo, pero perjudican a la
// persona, así que SIEMPRE pasan por revisión humana antes de autorizar
// (el instructivo dice que una vez consignada la asistencia no se modifica).
export const CODIGOS_ADVERSOS = ["02", "04", "05"];

// Compara códigos tal como llegan de Excel/BD: "5" → "05", " n " → "N", 5 → "05".
export function normalizarCodigo(v) {
  if (v === null || v === undefined) return null;
  const s = String(v).trim().toUpperCase();
  if (s === "") return null;
  if (/^\d$/.test(s)) return `0${s}`;
  return s;
}
