// Calendario laboral del formato RRHH: lunes a viernes del mes.
// Toda la aritmética de fechas es sobre strings YYYY-MM-DD y días UTC
// para no depender de la zona horaria del navegador/servidor (Venezuela
// es UTC-4 fijo, sin horario de verano).

const LETRAS = ["D", "L", "M", "M", "J", "V", "S"]; // índice = getUTCDay()

export const NOMBRES_MES = [
  "ENERO", "FEBRERO", "MARZO", "ABRIL", "MAYO", "JUNIO",
  "JULIO", "AGOSTO", "SEPTIEMBRE", "OCTUBRE", "NOVIEMBRE", "DICIEMBRE",
];

const pad = (n) => String(n).padStart(2, "0");

/** Días lunes–viernes del mes (mes 1–12) → [{ fecha, dia, letra, dow }]. */
export function diasLaborablesDelMes(anio, mes) {
  if (!Number.isInteger(anio) || !Number.isInteger(mes) || mes < 1 || mes > 12) {
    throw new RangeError(`Mes/año inválido: ${mes}/${anio}`);
  }
  const out = [];
  const total = new Date(Date.UTC(anio, mes, 0)).getUTCDate();
  for (let d = 1; d <= total; d++) {
    const dow = new Date(Date.UTC(anio, mes - 1, d)).getUTCDay();
    if (dow === 0 || dow === 6) continue;
    out.push({ fecha: `${anio}-${pad(mes)}-${pad(d)}`, dia: d, letra: LETRAS[dow], dow });
  }
  return out;
}

const DIAS_ISO = { 1: "LUNES", 2: "MARTES", 3: "MIÉRCOLES", 4: "JUEVES", 5: "VIERNES" };
/** Nombre del día en el formato de `horarios.dia` (solo lunes–viernes). */
export const nombreDia = (dow) => DIAS_ISO[dow] || null;

/** Primer y último día (YYYY-MM-DD) del mes. */
export function rangoDelMes(anio, mes) {
  const ultimo = new Date(Date.UTC(anio, mes, 0)).getUTCDate();
  return { desde: `${anio}-${pad(mes)}-01`, hasta: `${anio}-${pad(mes)}-${pad(ultimo)}` };
}

/** Mes anterior a una fecha YYYY-MM-DD → { anio, mes }. */
export function mesAnterior(fechaISO) {
  const [a, m] = fechaISO.split("-").map(Number);
  return m === 1 ? { anio: a - 1, mes: 12 } : { anio: a, mes: m - 1 };
}
