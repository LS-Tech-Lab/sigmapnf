// Puente entre la matriz en memoria (construirMatriz) y lo que guarda la BD
// (rrhh_guardar_reporte / rrhh_obtener_reporte). Funciones puras: las usan
// igual el navegador y la función serverless del cron.

import { diasLaborablesDelMes } from "./calendario.js";
import { construirMatriz, calcularAdvertencias, PARAMETROS_POR_DEFECTO } from "./resolverCodigos.js";
import { construirMatrizAdmin, detectarChoques, TIPO_ADMIN, TIPO_DOCENTE } from "./admin.js";
import { claveCedula } from "./cedula.js";

/** Datos devueltos por rrhh_datos_base → filas con celdas resueltas (docentes o administrativos según `datos.tipo`). */
export function matrizDesdeDatosBase({ datos, anio, mes, params = PARAMETROS_POR_DEFECTO }) {
  const dias = diasLaborablesDelMes(anio, mes);
  const tipo = datos.tipo === TIPO_ADMIN ? TIPO_ADMIN : TIPO_DOCENTE;

  const filas = tipo === TIPO_ADMIN
    ? construirMatrizAdmin({
        personal: datos.personal, dias, bloques: datos.bloques_admin, trimestres: datos.trimestres,
        asistencias: datos.asistencias, feriados: datos.feriados, novedades: datos.novedades, params,
      })
    : construirMatriz({
        docentes: datos.docentes, dias, horarios: datos.horarios, trimestres: datos.trimestres,
        asistencias: datos.asistencias, feriados: datos.feriados, novedades: datos.novedades, params,
      });

  // Los choques solo importan para las personas que están en ESTE reporte.
  const enReporte = new Set(filas.map(f => claveCedula(f.cedula)));
  const choquesHorario = detectarChoques(datos.cruce).filter(c => enReporte.has(claveCedula(c.cedula)));

  const advertencias = calcularAdvertencias({
    filas, dias, docentes: datos.docentes || [], asistencias: datos.asistencias, feriados: datos.feriados,
    sugerencias: datos.sugerencias_cedula || [], cedulasConocidas: datos.cedulas_conocidas || [], choquesHorario,
  });
  return { filas, dias, advertencias, tipo };
}

/** filas → payload para rrhh_guardar_reporte (incluye las celdas vacías: la huella las considera). */
export function construirPayload({ sede, programa = "", tipo = TIPO_DOCENTE, anio, mes, lapso = null, filas, dias, advertencias = {}, params = PARAMETROS_POR_DEFECTO }) {
  return {
    sede_id: sede, tipo, programa, anio, mes, lapso, advertencias,
    parametros: { ...params },
    personal: filas.map(({ celdas, ...p }) => p),
    celdas: filas.flatMap(f => dias.map(d => {
      const c = f.celdas[d.fecha] || {};
      return {
        cedula: f.cedula, fecha: d.fecha, codigo: c.codigo ?? null, codigo_auto: c.codigoAuto ?? null,
        requiere_revision: !!c.requiereRevision, motivo: c.motivo ?? null,
      };
    })),
  };
}

/** Lapso dominante del mes (el que cubre más días hábiles) para el campo PERIODO. */
export function lapsoDelMes(dias, trimestres) {
  const cuenta = new Map();
  for (const d of dias) {
    const t = trimestres.find(x => x.fecha_inicio && x.fecha_fin && d.fecha >= x.fecha_inicio && d.fecha <= x.fecha_fin);
    if (t) cuenta.set(t.lapso, (cuenta.get(t.lapso) || 0) + 1);
  }
  let mejor = null, max = 0;
  for (const [l, n] of cuenta) if (n > max) { mejor = l; max = n; }
  return mejor;
}

/** Respuesta de rrhh_obtener_reporte → { reporte, filas, dias } listos para la UI y el exportador. */
export function hidratarReporte({ reporte, celdas }) {
  const dias = diasLaborablesDelMes(reporte.anio, reporte.mes);
  const porClave = new Map(celdas.map(c => [`${c.cedula}|${c.fecha}`, c]));
  const filas = reporte.personal.map(p => ({
    ...p,
    celdas: Object.fromEntries(dias.map(d => {
      const c = porClave.get(`${p.cedula}|${d.fecha}`);
      return [d.fecha, c
        ? { codigo: c.codigo ?? null, codigoAuto: c.codigoAuto ?? null, requiereRevision: !!c.requiereRevision,
            motivo: c.motivo ?? null, origen: c.origen, revisadoPor: c.revisadoPor ?? null,
            revisadoEn: c.revisadoEn ?? null, nota: c.nota ?? null }
        : { codigo: null, codigoAuto: null, requiereRevision: false, motivo: null, origen: "AUTO" }];
    })),
  }));
  return { reporte, filas, dias };
}
