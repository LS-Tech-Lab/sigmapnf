// Resolvedor automático de códigos del formato RRHH.
//
// Principio de diseño — "revisión por excepción":
//   · Lo que el sistema puede probar solo (hay entrada y salida a tiempo,
//     es feriado del catálogo, hay una novedad registrada) se resuelve y
//     NO requiere que nadie lo mire.
//   · Lo que perjudica a la persona (02, 04, 05) o es contradictorio
//     (registro QR en un día con reposo, salida sin registrar…) se
//     resuelve provisionalmente y se marca `requiereRevision`. Solo eso
//     llega a la bandeja del revisor.
//
// Todo es función pura (sin red, sin Date.now) para poder probarla y para
// reusarla tal cual en el navegador y en la función serverless del cron.

import { partesHoraNormalizadas, timeToMin } from "../time.js";
import { lapsoParaFecha } from "../lapso.js";
import { nombreDia } from "./calendario.js";
import { claveCedula, esSinCedula } from "./cedula.js";
import {
  CODIGO_NORMAL, CODIGOS_ADVERSOS, normalizarCodigo, esCodigoValido,
} from "./codigos.js";

export const PARAMETROS_POR_DEFECTO = Object.freeze({
  tolEntradaMin: 10,   // minutos de gracia sobre el inicio de la 1ª clase
  tolSalidaMin: 10,    // minutos de gracia antes del fin de la última clase
  exigirSalida: true,  // sin SALIDA registrada → se marca para revisión
  horasJornada: 7,     // horas por día en las estadísticas (igual que el formato original: ×7)
});

const VE_OFFSET_MS = 4 * 3600 * 1000; // UTC-4 fijo, sin horario de verano

/** Minutos desde las 00:00 (hora de Venezuela) de un timestamp ISO/UTC. */
export function minutosVE(ts) {
  if (!ts) return null;
  const ms = new Date(ts).getTime();
  if (Number.isNaN(ms)) return null;
  return Math.floor((((ms - VE_OFFSET_MS) % 86400000) + 86400000) % 86400000 / 60000);
}

/** "HH:MM" para mensajes de revisión. */
export function hhmm(min) {
  return `${String(Math.floor(min / 60)).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}`;
}

/** horarios.hora ("7:00 - 8:30AM") → { ini, fin } en minutos, o null si no se puede leer. */
export function parseBloque(horaStr) {
  if (!horaStr) return null;
  const [ini, fin] = partesHoraNormalizadas(String(horaStr).trim());
  const a = timeToMin(ini), b = timeToMin(fin);
  if (!a && !b) return null;           // timeToMin devuelve 0 si no pudo leer
  if (b <= a) return null;             // bloque incoherente: no inventar un rango
  return { ini: a, fin: b };
}

/**
 * Resuelve UNA celda (persona × día).
 * @returns {{codigo: string|null, requiereRevision: boolean, motivo: string|null}}
 *   codigo null = el día no corresponde (sin clases ni registros): celda en blanco.
 */
export function resolverCodigoDia({
  feriado = null,          // { codigo, nombre } del catálogo, ya filtrado por sede
  novedad = null,          // { codigo } vigente ese día para esa persona
  bloques = [],            // [{ ini, fin }] clases programadas ese día
  entradaMin = null,       // minutos VE del registro ENTRADA (null = no hay)
  salidaMin = null,        // minutos VE del registro SALIDA
  sinCobertura = false,    // nadie escaneó en toda la sede ese día: el QR no operó
  params = PARAMETROS_POR_DEFECTO,
}) {
  const p = { ...PARAMETROS_POR_DEFECTO, ...params };
  const hayEntrada = entradaMin !== null;
  const novCod = normalizarCodigo(novedad?.codigo);

  // 1) Feriado de calendario: manda sobre todo lo demás.
  if (feriado) {
    return hayEntrada
      ? { codigo: feriado.codigo, requiereRevision: true,
          motivo: `Registró asistencia en día no laborable (${feriado.nombre}). ¿Corresponde 19 Trabajo extra?` }
      : { codigo: feriado.codigo, requiereRevision: false, motivo: null };
  }

  // 2) Novedad registrada que reemplaza la asistencia (06, 07, 08, 12, 19, 20, 21, 22).
  //    01 y 03 no entran acá: solo "justifican" una tardanza/salida detectada abajo.
  if (novCod && novCod !== "01" && novCod !== "03" && esCodigoValido(novCod)) {
    return hayEntrada && novCod !== "19" && novCod !== "08" && novCod !== "07"
      ? { codigo: novCod, requiereRevision: true,
          motivo: `Hay registro QR el mismo día de la novedad ${novCod}. Verificar cuál prevalece.` }
      : { codigo: novCod, requiereRevision: false, motivo: null };
  }

  // 3) Sin clases y sin escaneo: el día no le corresponde. Se deja en blanco
  //    (nunca se inventa una "N" sin evidencia).
  if (bloques.length === 0 && !hayEntrada) {
    return { codigo: null, requiereRevision: false, motivo: null };
  }

  const primeraIni = bloques.length ? Math.min(...bloques.map(b => b.ini)) : null;
  const ultimaFin  = bloques.length ? Math.max(...bloques.map(b => b.fin)) : null;

  // 3b) Día SIN COBERTURA: ninguna persona de la sede escaneó. Lo más probable es que el QR
  //     no estuviera en uso (o clases suspendidas), no que todos hayan faltado. No se infiere
  //     una inasistencia de la ausencia total de datos: queda en blanco y se avisa aparte.
  if (!hayEntrada && sinCobertura) {
    return { codigo: null, requiereRevision: false, motivo: null };
  }

  // 4) Tenía clases y no hay entrada → inasistencia injustificada (a revisar).
  if (!hayEntrada) {
    return {
      codigo: "05", requiereRevision: true,
      motivo: `Sin registro de entrada (${bloques.length} bloque${bloques.length === 1 ? "" : "s"} programado${bloques.length === 1 ? "" : "s"}, ${hhmm(primeraIni)}–${hhmm(ultimaFin)}).`,
    };
  }

  // 5) Escaneó en un día sin clases (recuperación, reunión…): asistencia normal.
  if (bloques.length === 0) {
    return { codigo: CODIGO_NORMAL, requiereRevision: false, motivo: null };
  }

  // 6) Entrada registrada ya terminadas las clases: no cuenta como presencia real.
  if (entradaMin >= ultimaFin) {
    return {
      codigo: "05", requiereRevision: true,
      motivo: `Entrada registrada a las ${hhmm(entradaMin)}, después de terminar las clases (${hhmm(ultimaFin)}).`,
    };
  }

  const tarde = entradaMin > primeraIni + p.tolEntradaMin;
  const sinSalida = salidaMin === null;
  const anticipada = !sinSalida && salidaMin < ultimaFin - p.tolSalidaMin;
  const justTardanza = novCod === "01";
  const justSalida = novCod === "03";

  const motivos = [];
  let codigo = CODIGO_NORMAL;

  if (tarde) {
    codigo = justTardanza ? "01" : "02";
    motivos.push(`Entrada ${hhmm(entradaMin)}, primera clase ${hhmm(primeraIni)} (+${entradaMin - primeraIni} min).`);
  }
  if (anticipada) {
    if (tarde) {
      // Una celda solo admite un código: gana la tardanza y se avisa.
      motivos.push(`Además salida anticipada ${hhmm(salidaMin)} (última clase ${hhmm(ultimaFin)}): el formato admite un solo código por día.`);
    } else {
      codigo = justSalida ? "03" : "04";
      motivos.push(`Salida ${hhmm(salidaMin)}, última clase termina ${hhmm(ultimaFin)} (−${ultimaFin - salidaMin} min).`);
    }
  }
  if (sinSalida && p.exigirSalida) {
    motivos.push("Sin registro de salida.");
  }

  const requiereRevision =
    CODIGOS_ADVERSOS.includes(codigo) || (tarde && anticipada) || (sinSalida && p.exigirSalida);

  return { codigo, requiereRevision, motivo: motivos.length ? motivos.join(" ") : null };
}

// ── Construcción de la matriz completa del mes ──────────────────────────────

export const enRango = (f, desde, hasta) => f >= desde && (!hasta || f <= hasta);

/** Registros QR → por cédula normalizada y día: primera entrada / última salida (minutos VE). */
export function indexarAsistencias(asistencias) {
  const regPorCedula = new Map();               // clave → Map(fecha → {entrada, salida})
  const fechasConEntrada = new Set();           // cobertura: días en que ALGUIEN escaneó
  for (const a of asistencias) {
    const min = minutosVE(a.hora_registro);
    if (min === null) continue;
    const k = claveCedula(a.cedula_docente);
    if (!regPorCedula.has(k)) regPorCedula.set(k, new Map());
    const m = regPorCedula.get(k);
    const r = m.get(a.fecha) || { entrada: null, salida: null };
    if (a.tipo === "SALIDA") r.salida = r.salida === null ? min : Math.max(r.salida, min);
    else { r.entrada = r.entrada === null ? min : Math.min(r.entrada, min); fechasConEntrada.add(a.fecha); }
    m.set(a.fecha, r);
  }
  return { regPorCedula, fechasConEntrada };
}

/** Novedades → por cédula normalizada. */
export function indexarNovedades(novedades) {
  const novPorCedula = new Map();
  for (const n of novedades) {
    const k = claveCedula(n.cedula);
    if (!novPorCedula.has(k)) novPorCedula.set(k, []);
    novPorCedula.get(k).push(n);
  }
  return novPorCedula;
}

/**
 * @param {object} a
 * @param {Array}  a.docentes     [{ id, cedula, nombre, cargo?, condicion? }]
 * @param {Array}  a.dias         salida de diasLaborablesDelMes()
 * @param {Array}  a.horarios     [{ docente_id, dia, hora, lapso }]
 * @param {Array}  a.trimestres   [{ lapso, fecha_inicio, fecha_fin }]
 * @param {Array}  a.asistencias  [{ cedula_docente, fecha, tipo, hora_registro }]
 * @param {Array}  a.feriados     [{ fecha, codigo, nombre }] (ya filtrados por sede)
 * @param {Array}  a.novedades    [{ cedula, fecha_desde, fecha_hasta, codigo }]
 */
export function construirMatriz({
  docentes, dias, horarios = [], trimestres = [], asistencias = [],
  feriados = [], novedades = [], params = PARAMETROS_POR_DEFECTO,
}) {
  const fer = new Map(feriados.map(f => [f.fecha, f]));

  const clasesPorDoc = new Map();               // docente_id → Map(lapso|dia → bloques[])
  for (const h of horarios) {
    const b = parseBloque(h.hora);
    if (!b) continue;
    const k = `${h.lapso}|${h.dia}`;
    if (!clasesPorDoc.has(h.docente_id)) clasesPorDoc.set(h.docente_id, new Map());
    const m = clasesPorDoc.get(h.docente_id);
    if (!m.has(k)) m.set(k, []);
    m.get(k).push(b);
  }

  // Los cruces por cédula usan la clave normalizada ("V-123" == "123").
  const { regPorCedula, fechasConEntrada } = indexarAsistencias(asistencias);
  const novPorCedula = indexarNovedades(novedades);

  const filas = [];
  for (const d of docentes) {
    const sinCedula = !!d.sin_cedula || esSinCedula(d.cedula);
    const clave = claveCedula(d.cedula);
    const clases = clasesPorDoc.get(d.id);
    const regs = sinCedula ? undefined : regPorCedula.get(clave);
    const nov = sinCedula ? [] : (novPorCedula.get(clave) || []);
    if (!clases && !regs && nov.length === 0) continue; // sin ninguna relación con el mes

    const celdas = {};
    for (const dia of dias) {
      // Quien no tiene cédula no puede marcar por QR ni tener novedades: no se puede
      // afirmar nada sobre su asistencia. Fila en blanco + aviso (ver calcularAdvertencias).
      if (sinCedula) { celdas[dia.fecha] = { codigo: null, codigoAuto: null, requiereRevision: false, motivo: null, origen: "AUTO" }; continue; }
      const lapso = lapsoParaFecha(dia.fecha, trimestres);
      const bloques = (lapso && clases?.get(`${lapso}|${nombreDia(dia.dow)}`)) || [];
      const reg = regs?.get(dia.fecha) || { entrada: null, salida: null };
      const nv = nov.find(n => enRango(dia.fecha, n.fecha_desde, n.fecha_hasta)) || null;
      const r = resolverCodigoDia({
        feriado: fer.get(dia.fecha) || null,
        novedad: nv,
        bloques,
        entradaMin: reg.entrada,
        salidaMin: reg.salida,
        sinCobertura: !fechasConEntrada.has(dia.fecha),
        params,
      });
      celdas[dia.fecha] = { ...r, codigoAuto: r.codigo, origen: "AUTO" };
    }
    filas.push({
      cedula: d.cedula, nombre: d.nombre, docenteId: d.id, sinCedula,
      cargo: d.cargo || "DOCENTE", condicion: d.condicion || null,
      horario: d.horario || null, celdas,
    });
  }
  filas.sort((x, y) => x.nombre.localeCompare(y.nombre, "es"));
  return filas;
}

/**
 * Avisos que NO son excepciones de una celda sino huecos en los datos de entrada.
 * Se guardan con el reporte (reportes_rrhh.advertencias) y exigen reconocimiento
 * explícito al autorizar: un reporte con huecos no debe firmarse sin saberlo.
 */
export function calcularAdvertencias({ filas, dias, docentes = [], asistencias = [], feriados = [], sugerencias = [], cedulasConocidas = [], choquesHorario = [] }) {
  const feriadoSet = new Set(feriados.map(f => f.fecha));
  const conScan = new Set(asistencias.filter(a => a.tipo !== "SALIDA").map(a => a.fecha));
  const habiles = dias.filter(d => !feriadoSet.has(d.fecha));
  const diasSinRegistros = habiles.filter(d => !conScan.has(d.fecha)).map(d => d.fecha);

  // Si los registros QR ya traen la cédula de esa persona, se propone (el servidor garantiza que es
  // única y que no es de otro docente). Es solo una sugerencia: vincularla es decisión de una persona.
  const sugPorDocente = new Map(sugerencias.map(x => [x.docente_id, x]));
  const sinCedula = filas.filter(f => f.sinCedula).map(f => {
    const sug = sugPorDocente.get(f.docenteId);
    return { id: f.docenteId, nombre: f.nombre, ...(sug ? { sugerida: { cedula: sug.cedula, registros: sug.registros } } : {}) };
  });

  // Registros QR cuya cédula no corresponde a NINGÚN docente de la sede: esa persona
  // aparecería como ausente aunque haya venido (típico: error de tecleo en el escaneo).
  // «Conocida» = docente O administrativo: el registro de cualquiera de los dos roles es legítimo.
  const conocidas = new Set([...docentes.map(d => d.cedula), ...cedulasConocidas, ...filas.map(f => f.cedula)].map(claveCedula).filter(Boolean));
  const huerfanos = new Map();
  for (const a of asistencias) {
    const k = claveCedula(a.cedula_docente);
    if (!k || conocidas.has(k)) continue;
    const h = huerfanos.get(k) || { cedula: a.cedula_docente, nombre: a.nombre_docente || "", dias: new Set() };
    h.dias.add(a.fecha); huerfanos.set(k, h);
  }
  const scansHuerfanos = [...huerfanos.values()].map(h => ({ cedula: h.cedula, nombre: h.nombre, dias: [...h.dias].sort() }));

  // Personal administrativo sin ningún bloque de horario definido en el mes: su fila queda en blanco.
  const sinHorario = filas.filter(f => f.sinHorario).map(f => ({ id: f.personalId, nombre: f.nombre }));

  // Personal administrativo que usó el horario de un trimestre ANTERIOR porque todavía no se le definió
  // el del trimestre en curso (informativo: conviene definirlo, pero no impide autorizar).
  const horarioHeredado = filas.filter(f => f.horarioHeredado)
    .flatMap(f => f.horarioHeredado.map(h => ({ id: f.personalId, nombre: f.nombre, para: h.para, de: h.de })));

  return { diasSinRegistros, totalDiasHabiles: habiles.length, sinCedula, scansHuerfanos, sinHorario, choquesHorario, horarioHeredado };
}

/**
 * Mes sin datos: ningún registro QR en todo el período y ningún día hábil con código
 * (ni novedad ni corrección manual). No es un reporte terminado: el cron lo omite y la
 * BD no lo pasa a LISTO (misma regla en la migración 0107).
 */
export function mesSinDatos(filas, advertencias) {
  const { diasSinRegistros = [], totalDiasHabiles = 0 } = advertencias || {};
  if (totalDiasHabiles === 0 || diasSinRegistros.length < totalDiasHabiles) return false;
  return !filas.some(f => diasSinRegistros.some(fecha => f.celdas[fecha]?.codigo != null));
}

/** Cuenta cuántas celdas hay por estado — alimenta las tarjetas de la UI y el cron. */
export function resumenRevision(filas) {
  let total = 0, auto = 0, pendientes = 0, revisadas = 0, vacias = 0;
  for (const f of filas) for (const c of Object.values(f.celdas)) {
    if (c.codigo === null || c.codigo === undefined) { vacias++; continue; }
    total++;
    if (c.requiereRevision && !c.revisadoPor) pendientes++;
    else if (c.requiereRevision) revisadas++;
    else auto++;
  }
  return { total, auto, pendientes, revisadas, vacias,
           pctAuto: total ? Math.round((auto / total) * 1000) / 10 : 100 };
}
