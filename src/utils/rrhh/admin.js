// Reporte RRHH del PERSONAL ADMINISTRATIVO.
//
// Reglas acordadas con la coordinación:
//   · Bloques fijos: MATUTINO 07:30–13:00 y VESPERTINO 13:00–17:30, por persona, día y trimestre.
//   · Un archivo APARTE del de docentes. Una persona con doble rol (misma cédula) aparece en
//     ambos; cada archivo se evalúa contra SUS bloques con el MISMO par entrada/salida del día
//     (la base admite una ENTRADA y una SALIDA por persona/día/sede).
//   · Choque administrativo ↔ clase = ADVERTENCIA (no bloquea).
//
// Todo es función pura, igual que resolverCodigos.js, para usarla en el navegador, en el cron y
// en las pruebas. El resolvedor de cada celda es el MISMO que el de docentes.

import { lapsoParaFecha } from "../lapso.js";
import { nombreDia } from "./calendario.js";
import { claveCedula } from "./cedula.js";
import {
  resolverCodigoDia, indexarAsistencias, indexarNovedades, enRango, parseBloque, PARAMETROS_POR_DEFECTO, hhmm,
} from "./resolverCodigos.js";

export const TIPO_DOCENTE = "DOCENTE";
export const TIPO_ADMIN = "ADMINISTRATIVO";
export const etiquetaTipo = (t) => (t === TIPO_ADMIN ? "Administrativos" : "Docentes");

export const BLOQUES_ADMIN = Object.freeze({
  MATUTINO:   Object.freeze({ etiqueta: "MATUTINO",   inicio: "07:30", fin: "13:00" }),
  VESPERTINO: Object.freeze({ etiqueta: "VESPERTINO", inicio: "13:00", fin: "17:30" }),
});
export const DIAS_ADMIN = Object.freeze(["LUNES", "MARTES", "MIÉRCOLES", "JUEVES", "VIERNES"]);
const ORDEN_DIA = Object.fromEntries(DIAS_ADMIN.map((d, i) => [d, i]));

/** "07:30" o "07:30:00" → minutos desde las 00:00. */
export function horaAMin(h) {
  const m = /^(\d{1,2}):(\d{2})/.exec(String(h ?? ""));
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
}

/**
 * Hora para MOSTRAR en pantalla, en formato de 12 horas: "07:30" (o 450 minutos) → "7:30 a. m.",
 * "13:00" → "1:00 p. m.". Usa espacios duros para que "7:30 a. m." no se parta entre líneas.
 * Los datos (base, reporte, cálculos) siguen en 24 horas: esto es solo presentación.
 */
export function hora12(h) {
  const min = typeof h === "number" ? h : horaAMin(h);
  if (min === null || !Number.isFinite(min)) return "";
  const hh = Math.floor(min / 60) % 24, mm = min % 60;
  const h12 = hh % 12 === 0 ? 12 : hh % 12;
  return `${h12}:${String(mm).padStart(2, "0")}\u00A0${hh < 12 ? "a.\u00A0m." : "p.\u00A0m."}`;
}

/** "07:30", "13:00" → "7:30 a. m.–1:00 p. m." */
export const rango12 = (inicio, fin) => `${hora12(inicio)}–${hora12(fin)}`;

/** Texto de la columna HORARIO del formato: MATUTINO / VESPERTINO / MATUTINO Y VESPERTINO. */
export function etiquetaHorarioAdmin(bloques) {
  const set = new Set(bloques.map(b => b.bloque));
  if (set.has("MATUTINO") && set.has("VESPERTINO")) return "MATUTINO Y VESPERTINO";
  if (set.has("MATUTINO")) return "MATUTINO";
  if (set.has("VESPERTINO")) return "VESPERTINO";
  return "";
}

/**
 * Trimestre cuyo horario administrativo rige en una fecha: el que la cubre o, entre trimestres
 * (vacaciones, cierre ya ocurrido), el ÚLTIMO que ya había empezado. El personal administrativo
 * sigue trabajando cuando terminan las clases: su horario no se corta con el trimestre.
 * null solo si todavía no había empezado ninguno.
 */
export function lapsoAdminDeFecha(fecha, trimestres) {
  const cubre = lapsoParaFecha(fecha, trimestres);
  if (cubre) return cubre;
  let ultimo = null;
  for (const t of trimestres || []) {
    if (t.fecha_inicio && t.fecha_inicio <= fecha && (!ultimo || t.fecha_inicio > ultimo.fecha_inicio)) ultimo = t;
  }
  return ultimo?.lapso || null;
}

/**
 * Horario de UNA persona que rige para el trimestre `base`: el definido para él o, si todavía no
 * se le definió ninguno (trimestre nuevo), el último definido en un trimestre anterior.
 * `heredado` avisa de ese segundo caso para que el reporte lo señale.
 */
export function lapsoEfectivoAdmin(base, lapsosConBloques, trimestres) {
  if (!base) return { lapso: null, heredado: false };
  if (lapsosConBloques.has(base)) return { lapso: base, heredado: false };
  const inicio = (trimestres || []).find(t => t.lapso === base)?.fecha_inicio;
  if (!inicio) return { lapso: null, heredado: false };
  let mejor = null;
  for (const t of trimestres) {
    if (t.fecha_inicio && t.fecha_inicio < inicio && lapsosConBloques.has(t.lapso) && (!mejor || t.fecha_inicio > mejor.fecha_inicio)) mejor = t;
  }
  return { lapso: mejor?.lapso || null, heredado: !!mejor };
}

/**
 * @param {object} a
 * @param {Array}  a.personal     [{ id, cedula, nombre, cargo, condicion, programa }]
 * @param {Array}  a.bloques      [{ personal_id, lapso, dia, bloque, hora_inicio, hora_fin }]
 * @param {Array}  a.trimestres   [{ lapso, fecha_inicio, fecha_fin }]
 */
export function construirMatrizAdmin({
  personal, dias, bloques = [], trimestres = [], asistencias = [], feriados = [], novedades = [], params = PARAMETROS_POR_DEFECTO,
}) {
  const fer = new Map(feriados.map(f => [f.fecha, f]));
  const { regPorCedula, fechasConEntrada } = indexarAsistencias(asistencias);
  const novPorCedula = indexarNovedades(novedades);

  const porPersona = new Map();                 // personal_id → { mapa: Map(lapso|dia → [{ini,fin}]), lista: [...] }
  for (const b of bloques) {
    const ini = horaAMin(b.hora_inicio), fin = horaAMin(b.hora_fin);
    if (ini === null || fin === null || fin <= ini) continue;   // un bloque ilegible no inventa horario
    if (!porPersona.has(b.personal_id)) porPersona.set(b.personal_id, { mapa: new Map(), lista: [] });
    const e = porPersona.get(b.personal_id);
    const k = `${b.lapso}|${b.dia}`;
    if (!e.mapa.has(k)) e.mapa.set(k, []);
    e.mapa.get(k).push({ ini, fin });
    e.lista.push(b);
  }

  const filas = [];
  for (const p of personal) {
    const clave = claveCedula(p.cedula);
    const regs = regPorCedula.get(clave);
    const nov = novPorCedula.get(clave) || [];
    const horario = porPersona.get(p.id);
    const lapsosConBloques = new Set((horario?.lista || []).map(b => b.lapso));

    let tieneBloquesEnElMes = false;
    const heredados = new Map();           // trimestre nuevo → trimestre del que se tomó el horario
    const celdas = {};
    for (const dia of dias) {
      // El horario administrativo rige por fecha, no solo dentro del trimestre de clases.
      const base = lapsoAdminDeFecha(dia.fecha, trimestres);
      const ef = lapsoEfectivoAdmin(base, lapsosConBloques, trimestres);
      const bloquesDia = (ef.lapso && horario?.mapa.get(`${ef.lapso}|${nombreDia(dia.dow)}`)) || [];
      if (bloquesDia.length) tieneBloquesEnElMes = true;
      if (bloquesDia.length && ef.heredado) heredados.set(base, ef.lapso);
      // Un día SIN bloque administrativo no le corresponde a este archivo aunque haya escaneado
      // (puede haber venido por sus clases): solo mandan feriados y novedades, nunca una «N».
      const reg = bloquesDia.length ? (regs?.get(dia.fecha) || { entrada: null, salida: null }) : { entrada: null, salida: null };
      const nv = nov.find(n => enRango(dia.fecha, n.fecha_desde, n.fecha_hasta)) || null;
      const r = resolverCodigoDia({
        feriado: fer.get(dia.fecha) || null,
        novedad: nv,
        bloques: bloquesDia,
        entradaMin: reg.entrada,
        salidaMin: reg.salida,
        sinCobertura: !fechasConEntrada.has(dia.fecha),
        params,
      });
      celdas[dia.fecha] = { ...r, codigoAuto: r.codigo, origen: "AUTO" };
    }
    filas.push({
      cedula: p.cedula, nombre: p.nombre, personalId: p.id, docenteId: null, sinCedula: false,
      sinHorario: !tieneBloquesEnElMes,
      horarioHeredado: heredados.size ? [...heredados].map(([para, de]) => ({ para, de })) : null,
      cargo: p.cargo || "ASISTENTE ADMINISTRATIVO", condicion: p.condicion || null,
      programa: p.programa || "", horario: etiquetaHorarioAdmin(horario?.lista || []) || null, celdas,
    });
  }
  filas.sort((x, y) => x.nombre.localeCompare(y.nombre, "es"));
  return filas;
}

/**
 * Choques entre bloques administrativos y clases de la MISMA persona (doble rol).
 * Solo se advierte; un solapamiento estricto (tocarse en el borde, 13:00–13:00, no es choque).
 * @param {{admin: Array, clases: Array}} cruce  salida de _rrhh_cruce / rrhh_cruce_admin_docente
 */
export function detectarChoques(cruce) {
  const admin = cruce?.admin || [], clases = cruce?.clases || [];
  const clasesPor = new Map();
  for (const c of clases) {
    const b = parseBloque(c.hora);
    if (!b) continue;
    const k = `${claveCedula(c.cedula)}|${c.lapso}|${c.dia}`;
    if (!clasesPor.has(k)) clasesPor.set(k, []);
    clasesPor.get(k).push({ ...b, programa: c.programa || "" });
  }
  const out = [];
  for (const a of admin) {
    const ini = horaAMin(a.hora_inicio), fin = horaAMin(a.hora_fin);
    if (ini === null || fin === null) continue;
    for (const c of clasesPor.get(`${claveCedula(a.cedula)}|${a.lapso}|${a.dia}`) || []) {
      const solape = Math.min(fin, c.fin) - Math.max(ini, c.ini);
      if (solape > 0) {
        out.push({
          cedula: a.cedula, nombre: a.nombre, lapso: a.lapso, dia: a.dia, bloque: a.bloque,
          admin: `${hhmm(ini)}–${hhmm(fin)}`, clase: `${hhmm(c.ini)}–${hhmm(c.fin)}`, programa: c.programa, solapeMin: solape,
        });
      }
    }
  }
  return out.sort((x, y) => x.nombre.localeCompare(y.nombre, "es") || ORDEN_DIA[x.dia] - ORDEN_DIA[y.dia] || x.clase.localeCompare(y.clase));
}

/**
 * Texto corto de un choque para avisos. `formato` "12h" lo escribe con horas de 12 horas
 * (pantalla de horarios); por defecto 24 h, como el resto del reporte exportado.
 */
export const textoChoque = (c, formato = "24h") => {
  const f = formato === "12h" ? (r) => String(r).split("–").map(hora12).join("–") : (r) => r;
  return `${c.nombre}: ${c.dia.charAt(0) + c.dia.slice(1).toLowerCase()} ${c.bloque.toLowerCase()} ${f(c.admin)} choca con una clase ${f(c.clase)}${c.programa ? ` (${c.programa})` : ""} — ${c.solapeMin} min`;
};
