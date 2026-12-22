/**
 * Avisos persistidos en `reportes_rrhh.advertencias` (docs/FLUJO_REPORTE_RRHH.md).
 * Funciones puras: las usan la pantalla del reporte y su modal de autorización.
 */

export const hayAvisos = (a) => !!(
  a?.diasSinRegistros?.length || a?.sinCedula?.length || a?.scansHuerfanos?.length ||
  a?.sinHorario?.length || a?.choquesHorario?.length || a?.horarioHeredado?.length
);

const plural = (n, uno, varios) => `${n} ${n === 1 ? uno : varios}`;

/** Una línea legible por cada tipo de aviso que tenga elementos (los vacíos no se listan). */
export function lineasAvisos(a) {
  if (!a) return [];
  const n = (k) => a[k]?.length || 0;
  const L = [];
  if (n("diasSinRegistros")) L.push(`${plural(n("diasSinRegistros"), "día sin registros QR", "días sin registros QR")} (quedan en blanco)`);
  if (n("sinCedula")) L.push(`${plural(n("sinCedula"), "docente sin cédula", "docentes sin cédula")}`);
  if (n("scansHuerfanos")) L.push(`${plural(n("scansHuerfanos"), "cédula desconocida", "cédulas desconocidas")} en los registros QR`);
  if (n("sinHorario")) L.push(`${plural(n("sinHorario"), "administrativo sin horario definido", "administrativos sin horario definido")}`);
  if (n("horarioHeredado")) L.push(`${plural(n("horarioHeredado"), "administrativo con el horario de un trimestre anterior", "administrativos con el horario de un trimestre anterior")}`);
  if (n("choquesHorario")) L.push(`${plural(n("choquesHorario"), "choque", "choques")} entre horario administrativo y clases (solo advertencia)`);
  return L;
}
