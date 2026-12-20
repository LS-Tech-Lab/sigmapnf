// Capa de acceso a datos del reporte RRHH. Toda la lógica de negocio vive en
// src/utils/rrhh (pura y testeada) y en las RPC de la migración 0105; esto
// solo orquesta las llamadas.

import { supabase } from "../../../lib/supabase";
import { rangoDelMes } from "../../../utils/rrhh/calendario";
import { PARAMETROS_POR_DEFECTO } from "../../../utils/rrhh/resolverCodigos";
import { matrizDesdeDatosBase, construirPayload, lapsoDelMes, hidratarReporte } from "../../../utils/rrhh/payload";
import { BLOQUES_ADMIN, TIPO_DOCENTE } from "../../../utils/rrhh/admin";
import { claveCedula } from "../../../utils/rrhh/cedula";
import { normalizarCedula, cedulaTieneFormatoValido, MSG_CEDULA_INVALIDA } from "../../../utils/cedula";

/** Error con mensaje ya redactado para la persona usuaria (viene de las RPC). */
export class ErrorRRHH extends Error {
  constructor(mensaje, codigo) { super(mensaje); this.codigo = codigo; this.esRRHH = true; }
}

function desenvolver(data, error) {
  if (error) throw error;
  if (data && data.ok === false) throw new ErrorRRHH(data.mensaje || "No se pudo completar la operación.", data.codigo);
  return data;
}

export async function obtenerReporte({ sede, programa = "", anio, mes, tipo = TIPO_DOCENTE }) {
  const { data, error } = await supabase.rpc("rrhh_obtener_reporte", { p_sede: sede, p_programa: programa, p_anio: anio, p_mes: mes, p_tipo: tipo });
  const r = desenvolver(data, error);
  return r.reporte ? hidratarReporte({ reporte: r.reporte, celdas: r.celdas || [] }) : null;
}

/** Lee los datos, resuelve los códigos en el navegador y guarda (conserva lo ya revisado). */
export async function generarReporte({ sede, programa = "", anio, mes, tipo = TIPO_DOCENTE, params = PARAMETROS_POR_DEFECTO }) {
  const { data, error } = await supabase.rpc("rrhh_datos_base", { p_sede: sede, p_programa: programa, p_anio: anio, p_mes: mes, p_tipo: tipo });
  const { datos } = desenvolver(data, error);
  const { filas, dias, advertencias } = matrizDesdeDatosBase({ datos, anio, mes, params });
  if (filas.length === 0) {
    throw new ErrorRRHH(tipo === "ADMINISTRATIVO"
      ? "No hay personal administrativo activo en esta sede/programa. Regístrelo en la pestaña «Personal administrativo»."
      : "No hay docentes con horario, registros QR ni novedades en ese mes para esta sede/programa.", "SIN_PERSONAL");
  }
  const lapso = lapsoDelMes(dias, datos.trimestres);
  const payload = construirPayload({ sede, programa, tipo, anio, mes, lapso, filas, dias, advertencias, params });
  const g = await supabase.rpc("rrhh_guardar_reporte", { p_payload: payload });
  desenvolver(g.data, g.error);
  return obtenerReporte({ sede, programa, anio, mes, tipo });
}

/**
 * Avisos de dispositivo de los registros QR del mes (migración 0116): HUELLA_COMPARTIDA,
 * DISPOSITIVO_NUEVO y SIN_HUELLA. Son informativos: no cambian ningún código del reporte.
 * La RPC valida permiso, sede y programa; si falla, el mensaje llega tal cual desde la base.
 */
export async function listarAlertasDispositivo({ sede, anio, mes }) {
  const { desde, hasta } = rangoDelMes(anio, mes);
  const { data, error } = await supabase.rpc("rrhh_alertas_dispositivo", { p_sede: sede, p_desde: desde, p_hasta: hasta });
  if (error) throw error;
  return data || [];
}

export async function revisarCelda({ reporteId, cedula, fecha, codigo, nota = null }) {
  const { data, error } = await supabase.rpc("rrhh_revisar_celda", { p_reporte: reporteId, p_cedula: cedula, p_fecha: fecha, p_codigo: codigo, p_nota: nota });
  return desenvolver(data, error);
}

export async function cambiarEstado({ reporteId, estado, datos = {} }) {
  const { data, error } = await supabase.rpc("rrhh_cambiar_estado", { p_reporte: reporteId, p_estado: estado, p_datos: datos });
  return desenvolver(data, error);
}

// ── Feriados y novedades (tablas con RLS; no hay RPC porque no hay lógica) ──
export async function listarFeriados({ anio, mes }) {
  const { desde, hasta } = rangoDelMes(anio, mes);
  const { data, error } = await supabase.from("feriados_rrhh").select("id, fecha, codigo, nombre, sede_id")
    .gte("fecha", desde).lte("fecha", hasta).order("fecha");
  if (error) throw error;
  return data || [];
}
export async function crearFeriado({ fecha, codigo, nombre, sedeId }) {
  const { error } = await supabase.from("feriados_rrhh").insert({ fecha, codigo, nombre: nombre.trim(), sede_id: sedeId || null });
  if (error) throw error;
}
export async function borrarFeriado(id) {
  const { error } = await supabase.from("feriados_rrhh").delete().eq("id", id);
  if (error) throw error;
}

export async function listarNovedades({ sede, anio, mes }) {
  const { desde, hasta } = rangoDelMes(anio, mes);
  const { data, error } = await supabase.from("novedades_rrhh").select("id, cedula, fecha_desde, fecha_hasta, codigo, nota, ambito")
    .eq("sede_id", sede).lte("fecha_desde", hasta).gte("fecha_hasta", desde).order("fecha_desde");
  if (error) throw error;
  return data || [];
}
/** A qué reporte aplica una novedad (columna `ambito` de la 0109). TODOS = reposo, vacaciones… */
export const AMBITOS_NOVEDAD = Object.freeze({ TODOS: "Todos los reportes", DOCENTE: "Solo docentes", ADMINISTRATIVO: "Solo administrativos" });
export const AMBITO_CORTO = Object.freeze({ TODOS: "Todos", DOCENTE: "Docentes", ADMINISTRATIVO: "Administrativos" });

export async function crearNovedad({ sede, cedula, desde, hasta, codigo, nota, ambito = "TODOS" }) {
  if (!AMBITOS_NOVEDAD[ambito]) throw new ErrorRRHH("Ámbito de la novedad no válido.", "AMBITO_INVALIDO");
  const { error } = await supabase.from("novedades_rrhh").insert({ sede_id: sede, cedula, fecha_desde: desde, fecha_hasta: hasta, codigo, nota: nota?.trim() || null, ambito });
  if (error) throw error;
}
export async function borrarNovedad(id) {
  const { error } = await supabase.from("novedades_rrhh").delete().eq("id", id);
  if (error) throw error;
}
export async function listarDocentesConCedula(sede) {
  const { data, error } = await supabase.from("docentes").select("cedula, nombre_display, nombre_raw").eq("sede_id", sede).not("cedula", "is", null).order("nombre_raw");
  if (error) throw error;
  return (data || []).map(d => ({ cedula: d.cedula, nombre: d.nombre_display || d.nombre_raw }));
}

/**
 * A quién se le puede registrar una novedad: docentes con cédula + personal administrativo.
 * Quien tiene doble rol (misma cédula) sale UNA vez, con ambos roles. Las personas administrativas
 * desactivadas se devuelven con `activo: false` (para poder nombrar novedades antiguas, no para elegirlas).
 */
export async function listarPersonasParaNovedades(sede) {
  const [docentes, admin] = await Promise.all([listarDocentesConCedula(sede), listarPersonalAdmin(sede)]);
  const porClave = new Map();
  for (const d of docentes) porClave.set(claveCedula(d.cedula), { cedula: d.cedula, nombre: d.nombre, roles: ["DOCENTE"], activo: true });
  for (const p of admin) {
    const k = claveCedula(p.cedula), e = porClave.get(k);
    if (e) e.roles.push("ADMINISTRATIVO");
    else porClave.set(k, { cedula: p.cedula, nombre: p.nombre, roles: ["ADMINISTRATIVO"], activo: !!p.activo });
  }
  return [...porClave.values()].sort((a, b) => String(a.nombre).localeCompare(String(b.nombre), "es"));
}

// ── Personal administrativo y sus horarios (tablas con RLS; mismos permisos que docentes) ──
const errorUnico = (e, msg) => { if (e?.code === "23505") throw new ErrorRRHH(msg, "DUPLICADO"); throw e; };

export async function listarTrimestres() {
  const { data, error } = await supabase.from("trimestres").select("lapso, fecha_inicio, fecha_fin, estado")
    .order("fecha_inicio", { ascending: false }).limit(12);
  if (error) throw error;
  return data || [];
}

export async function listarPersonalAdmin(sede) {
  const { data, error } = await supabase.from("personal_admin").select("id, cedula, nombre, cargo, condicion, programa, activo")
    .eq("sede_id", sede).order("nombre");
  if (error) throw error;
  return data || [];
}

/**
 * Crea (sin id) o actualiza (con id) una persona. La cédula se guarda en el formato canónico del
 * sistema —solo dígitos, igual que `docentes` y que el escaneo QR— y se exige de 6 a 9 dígitos.
 * Antes se conservaba la letra de extranjero ("E12345678"), que jamás cruza con lo que envía el QR
 * (siempre solo dígitos): esa persona quedaba con todo el mes en inasistencia injustificada.
 */
export async function guardarPersonalAdmin({ id, sede, cedula, nombre, cargo, condicion, programa, activo = true }) {
  const cedulaNorm = normalizarCedula(cedula);
  if (!cedulaTieneFormatoValido(cedulaNorm)) throw new ErrorRRHH(MSG_CEDULA_INVALIDA, "CEDULA_INVALIDA");
  const fila = {
    cedula: cedulaNorm,
    nombre: String(nombre || "").trim(), cargo: String(cargo || "").trim() || "ASISTENTE ADMINISTRATIVO",
    condicion: condicion || null, programa: programa || "", activo,
  };
  const r = id
    ? await supabase.from("personal_admin").update(fila).eq("id", id)
    : await supabase.from("personal_admin").insert({ ...fila, sede_id: sede });
  if (r.error) errorUnico(r.error, "Ya hay una persona con esa cédula en esta sede.");
}

/** Activa o desactiva a una persona SIN tocar sus demás datos (no revalida la cédula). */
export async function setActivoPersonalAdmin({ id, activo }) {
  const { error } = await supabase.from("personal_admin").update({ activo: !!activo }).eq("id", id);
  if (error) throw error;
}

export async function listarHorariosAdmin(personalIds, lapso) {
  if (!personalIds.length) return [];
  const { data, error } = await supabase.from("horarios_admin").select("personal_id, dia, bloque, hora_inicio, hora_fin")
    .eq("lapso", lapso).in("personal_id", personalIds);
  if (error) throw error;
  return (data || []).map(h => ({ ...h, hora_inicio: String(h.hora_inicio).slice(0, 5), hora_fin: String(h.hora_fin).slice(0, 5) }));
}

/** Activa o desactiva UN bloque (persona × lapso × día × matutino/vespertino). Las horas son las acordadas. */
export async function setBloqueAdmin({ personalId, lapso, dia, bloque, activo }) {
  if (activo) {
    const b = BLOQUES_ADMIN[bloque];
    const { error } = await supabase.from("horarios_admin").insert({ personal_id: personalId, lapso, dia, bloque, hora_inicio: b.inicio, hora_fin: b.fin });
    if (error && error.code !== "23505") throw error;          // ya estaba activo: no es un error
  } else {
    const { error } = await supabase.from("horarios_admin").delete()
      .eq("personal_id", personalId).eq("lapso", lapso).eq("dia", dia).eq("bloque", bloque);
    if (error) throw error;
  }
}

/** Copia los bloques de un lapso a otro (sin pisar lo que ya haya en el destino). Devuelve cuántos agregó. */
export async function copiarHorariosAdmin({ personalIds, desde, hacia }) {
  const origen = await listarHorariosAdmin(personalIds, desde);
  const destino = new Set((await listarHorariosAdmin(personalIds, hacia)).map(h => `${h.personal_id}|${h.dia}|${h.bloque}`));
  const nuevos = origen.filter(h => !destino.has(`${h.personal_id}|${h.dia}|${h.bloque}`))
    .map(h => ({ personal_id: h.personal_id, lapso: hacia, dia: h.dia, bloque: h.bloque, hora_inicio: h.hora_inicio, hora_fin: h.hora_fin }));
  if (nuevos.length) {
    const { error } = await supabase.from("horarios_admin").insert(nuevos);
    if (error) throw error;
  }
  return nuevos.length;
}

/** Clases de las personas con doble rol en un lapso (para avisar de choques al definir el horario). */
export async function obtenerCruce(sede, lapso) {
  const { data, error } = await supabase.rpc("rrhh_cruce_admin_docente", { p_sede: sede, p_lapso: lapso });
  return desenvolver(data, error).cruce;
}
