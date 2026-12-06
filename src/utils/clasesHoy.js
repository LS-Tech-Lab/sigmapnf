// ── Clases de hoy ─────────────────────────────────────────────────────────────
// Lógica pura detrás del panel "Hoy" del Resumen. Todo se calcula en hora de
// Venezuela (America/Caracas, UTC-4 fijo): entre las 8:00pm y la medianoche UTC
// ya cambió de día, pero en Venezuela no — mismo motivo que fechaHoyVE() en
// time.js. La fecha actual se inyecta como parámetro para poder testearla.
import { DAYS } from "../constants";
import { partesHoraNormalizadas, timeToMin, diaSemanaVE } from "./time";
import { parseClase } from "./parsing";

const ZONA = "America/Caracas";

/** Día de la semana (LUNES..DOMINGO), minutos desde medianoche y fecha ISO en hora de Venezuela. */
export function ahoraVE(fecha = new Date()) {
  const fechaISO = fecha.toLocaleDateString("en-CA", { timeZone: ZONA });
  const partes = new Intl.DateTimeFormat("en-GB", {
    timeZone: ZONA, hour: "2-digit", minute: "2-digit", hour12: false,
  }).formatToParts(fecha);
  const hh = Number(partes.find((p) => p.type === "hour").value) % 24;
  const mm = Number(partes.find((p) => p.type === "minute").value);
  return { fechaISO, dia: diaSemanaVE(fechaISO), minutos: hh * 60 + mm };
}

/** Rango [inicio, fin] en minutos de una clase; null si la hora no se puede interpretar. */
export function rangoMinutos(horaStr) {
  const [ini, fin] = partesHoraNormalizadas(horaStr);
  const a = timeToMin(ini);
  const b = timeToMin(fin);
  if (!ini || !fin || b <= a) return null;
  return { inicio: a, fin: b, inicioTxt: ini, finTxt: fin };
}

// La tabla `horarios` NO guarda texto de docente/materia: trae docente_id/materia_id y, por el join
// del select, `docentes.nombre_raw` / `materias.nombre_raw`. Para filas antiguas sin vínculo queda
// solo `clase` ("MATERIA\nPROF. NOMBRE"). Misma prioridad que byDocente/byMateria en useDataSync.
export const claveDocente = (r) => r.docentes?.nombre_raw || parseClase(r.clase).docente || null;
export const claveMateria = (r) => r.materias?.nombre_raw || r.materia || parseClase(r.clase).materia || null;

const norm = (s) => String(s || "").trim().toUpperCase();

/**
 * Agrupa las clases de un día según su estado respecto a la hora actual.
 * - enCurso:    empezó y todavía no termina
 * - siguientes: aún no empiezan (y las de hora ilegible, al final)
 * - terminadas: ya terminaron
 * Si ese día no hay clases (fin de semana o sin carga), devuelve `proximoDia`
 * con el siguiente día hábil que sí tiene clases.
 */
export function clasesDeHoy(data, { dia, minutos }) {
  const hoy = norm(dia);
  const filas = (data || []).filter((r) => norm(r.dia) === hoy);
  const enCurso = [], siguientes = [], terminadas = [], sinHora = [];

  for (const r of filas) {
    const rg = rangoMinutos(r.hora);
    if (!rg) { sinHora.push({ ...r }); continue; }
    const item = { ...r, ...rg };
    if (minutos >= rg.fin) terminadas.push(item);
    else if (minutos >= rg.inicio) enCurso.push(item);
    else siguientes.push(item);
  }
  const porHora = (a, b) => a.inicio - b.inicio || String(a.seccion).localeCompare(String(b.seccion));
  enCurso.sort(porHora); siguientes.sort(porHora); terminadas.sort(porHora);

  let proximoDia = null;
  if (filas.length === 0) {
    const orden = DAYS.map(norm);
    // Desde mañana hacia adelante, dando la vuelta a la semana (sábado/domingo → lunes).
    const idxHoy = orden.indexOf(hoy);
    for (let i = 1; i <= orden.length; i++) {
      const d = orden[(idxHoy === -1 ? i - 1 : idxHoy + i) % orden.length];
      const n = (data || []).filter((r) => norm(r.dia) === d).length;
      if (n > 0) { proximoDia = { dia: d, total: n }; break; }
    }
  }

  return {
    dia: hoy, total: filas.length,
    enCurso, siguientes: [...siguientes, ...sinHora], terminadas, proximoDia,
  };
}
