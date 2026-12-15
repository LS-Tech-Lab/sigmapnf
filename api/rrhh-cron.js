// api/rrhh-cron.js — RRHH-1: genera cada mes los borradores del reporte de
// asistencia para RRHH, de todas las sedes y programas, sin que nadie lo pida.
//
// Lo dispara Vercel Cron el día 1 de cada mes (vercel.json → "crons"). Cuando
// la persona responsable abre «Reporte RRHH» el borrador ya está armado y solo
// le queda revisar las excepciones, autorizar y descargar el Excel.
//
// Seguridad:
//   · Vercel envía `Authorization: Bearer ${CRON_SECRET}`. Sin CRON_SECRET
//     configurado el endpoint se niega a correr (nunca queda abierto).
//   · Usa la Service Role Key SOLO para llamar a las funciones internas
//     _rrhh_* (REVOKE a authenticated/anon, GRANT solo a service_role).
//   · Nunca autoriza ni envía nada: el instructivo exige firma del jefe.
//   · No pisa reportes AUTORIZADOS (la RPC devuelve REPORTE_BLOQUEADO) y al
//     regenerar conserva las celdas que una persona ya revisó.

import { timingSafeEqual } from "node:crypto";
import { fechaHoyVE } from "../src/utils/time.js";
import { mesSinDatos } from "../src/utils/rrhh/resolverCodigos.js";
import { mesAnterior } from "../src/utils/rrhh/calendario.js";
import { matrizDesdeDatosBase, construirPayload, lapsoDelMes } from "../src/utils/rrhh/payload.js";

export const config = { maxDuration: 60 };

const mismoSecreto = (a, b) => {
  const x = Buffer.from(a || ""), y = Buffer.from(b || "");
  return x.length === y.length && x.length > 0 && timingSafeEqual(x, y);
};

export default async function handler(req, res) {
  if (req.method !== "GET" && req.method !== "POST") return res.status(405).json({ error: "Método no permitido" });

  const { SUPABASE_URL, VITE_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, CRON_SECRET } = process.env;
  const base = SUPABASE_URL || VITE_SUPABASE_URL;
  if (!CRON_SECRET || !base || !SUPABASE_SERVICE_ROLE_KEY) {
    return res.status(500).json({ error: "Falta configuración del servidor (CRON_SECRET / Supabase)." });
  }
  const token = (req.headers.authorization || "").replace(/^Bearer\s+/i, "");
  if (!mismoSecreto(token, CRON_SECRET)) return res.status(401).json({ error: "No autorizado" });

  // Mes objetivo: el mes anterior a hoy (hora de Venezuela). ?anio=&mes= permite repetir un mes.
  const q = req.query || {};
  const objetivo = q.anio && q.mes ? { anio: Number(q.anio), mes: Number(q.mes) } : mesAnterior(fechaHoyVE());
  if (!Number.isInteger(objetivo.anio) || !Number.isInteger(objetivo.mes) || objetivo.mes < 1 || objetivo.mes > 12) {
    return res.status(400).json({ error: "anio/mes inválidos" });
  }

  const headers = { apikey: SUPABASE_SERVICE_ROLE_KEY, Authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`, "Content-Type": "application/json" };
  const rpc = async (nombre, body) => {
    const r = await fetch(`${base}/rest/v1/rpc/${nombre}`, { method: "POST", headers, body: JSON.stringify(body) });
    if (!r.ok) throw new Error(`${nombre}: HTTP ${r.status}`);
    return r.json();
  };

  const resumen = { ...objetivo, generados: [], omitidos: [], errores: [] };
  try {
    const rs = await fetch(`${base}/rest/v1/sedes?activa=eq.true&select=id`, { headers });
    if (!rs.ok) throw new Error(`sedes: HTTP ${rs.status}`);
    const sedes = (await rs.json()).map(s => s.id);

    // Dos archivos por sede: uno para docentes y otro para administrativos (misma cédula = aparece en ambos).
    const TIPOS = [
      { tipo: "DOCENTE",        etiqueta: "",                  programas: (sede) => rpc("_rrhh_programas_con_horario", { p_sede: sede, p_anio: objetivo.anio, p_mes: objetivo.mes }) },
      { tipo: "ADMINISTRATIVO", etiqueta: "administrativos / ", programas: (sede) => rpc("_rrhh_programas_admin", { p_sede: sede }) },
    ];
    for (const sede of sedes) {
      for (const t of TIPOS) {
        let programas;
        try { programas = await t.programas(sede); }
        catch (e) { resumen.errores.push({ reporte: `${sede} / ${t.etiqueta}programas`, error: String(e.message || e) }); continue; }
        for (const programa of programas) {
          const etiqueta = `${sede} / ${t.etiqueta}${programa}`;
          try {
            const datos = await rpc("_rrhh_datos_base", { p_sede: sede, p_programa: programa, p_anio: objetivo.anio, p_mes: objetivo.mes, p_tipo: t.tipo });
            const { filas, dias, advertencias } = matrizDesdeDatosBase({ datos, anio: objetivo.anio, mes: objetivo.mes });
            if (filas.length === 0) { resumen.omitidos.push({ reporte: etiqueta, motivo: "sin personal" }); continue; }
            if (mesSinDatos(filas, advertencias)) { resumen.omitidos.push({ reporte: etiqueta, motivo: "sin registros QR" }); continue; }
            const payload = construirPayload({ sede, programa, tipo: t.tipo, anio: objetivo.anio, mes: objetivo.mes, lapso: lapsoDelMes(dias, datos.trimestres), filas, dias, advertencias });
            const r = await rpc("_rrhh_guardar_reporte", { p_payload: payload, p_usuario: null, p_elaborado_nombre: "Generado automáticamente (SIGMA PNF)", p_elaborado_cargo: null });
            if (r.ok) resumen.generados.push({ reporte: etiqueta, estado: r.estado, pendientes: r.pendientes });
            else resumen.omitidos.push({ reporte: etiqueta, motivo: r.codigo });
          } catch (e) { resumen.errores.push({ reporte: etiqueta, error: String(e.message || e) }); }
        }
      }
    }
  } catch (e) {
    return res.status(502).json({ ...resumen, error: String(e.message || e) });
  }
  return res.status(resumen.errores.length ? 207 : 200).json(resumen);
}
