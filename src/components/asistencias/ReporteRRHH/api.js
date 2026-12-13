// Capa de acceso a datos del reporte RRHH. Toda la lógica de negocio vive en
// src/utils/rrhh (pura y testeada) y en las RPC de la migración 0105; esto
// solo orquesta las llamadas.

import { supabase } from "../../../lib/supabase";
import { rangoDelMes } from "../../../utils/rrhh/calendario";
import { PARAMETROS_POR_DEFECTO } from "../../../utils/rrhh/resolverCodigos";
import { matrizDesdeDatosBase, construirPayload, lapsoDelMes, hidratarReporte } from "../../../utils/rrhh/payload";

/** Error con mensaje ya redactado para la persona usuaria (viene de las RPC). */
export class ErrorRRHH extends Error {
  constructor(mensaje, codigo) { super(mensaje); this.codigo = codigo; this.esRRHH = true; }
}

function desenvolver(data, error) {
  if (error) throw error;
  if (data && data.ok === false) throw new ErrorRRHH(data.mensaje || "No se pudo completar la operación.", data.codigo);
  return data;
}

export async function obtenerReporte({ sede, programa = "", anio, mes }) {
  const { data, error } = await supabase.rpc("rrhh_obtener_reporte", { p_sede: sede, p_programa: programa, p_anio: anio, p_mes: mes });
  const r = desenvolver(data, error);
  return r.reporte ? hidratarReporte({ reporte: r.reporte, celdas: r.celdas || [] }) : null;
}

/** Lee los datos, resuelve los códigos en el navegador y guarda (conserva lo ya revisado). */
export async function generarReporte({ sede, programa = "", anio, mes, params = PARAMETROS_POR_DEFECTO }) {
  const { data, error } = await supabase.rpc("rrhh_datos_base", { p_sede: sede, p_programa: programa, p_anio: anio, p_mes: mes });
  const { datos } = desenvolver(data, error);
  const { filas, dias, advertencias } = matrizDesdeDatosBase({ datos, anio, mes, params });
  if (filas.length === 0) {
    throw new ErrorRRHH("No hay docentes con horario, registros QR ni novedades en ese mes para esta sede/programa.", "SIN_PERSONAL");
  }
  const lapso = lapsoDelMes(dias, datos.trimestres);
  const payload = construirPayload({ sede, programa, anio, mes, lapso, filas, dias, advertencias, params });
  const g = await supabase.rpc("rrhh_guardar_reporte", { p_payload: payload });
  desenvolver(g.data, g.error);
  return obtenerReporte({ sede, programa, anio, mes });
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
  const { data, error } = await supabase.from("novedades_rrhh").select("id, cedula, fecha_desde, fecha_hasta, codigo, nota")
    .eq("sede_id", sede).lte("fecha_desde", hasta).gte("fecha_hasta", desde).order("fecha_desde");
  if (error) throw error;
  return data || [];
}
export async function crearNovedad({ sede, cedula, desde, hasta, codigo, nota }) {
  const { error } = await supabase.from("novedades_rrhh").insert({ sede_id: sede, cedula, fecha_desde: desde, fecha_hasta: hasta, codigo, nota: nota?.trim() || null });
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
