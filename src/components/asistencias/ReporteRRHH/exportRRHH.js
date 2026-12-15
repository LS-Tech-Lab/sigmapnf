// Descarga del Excel RRHH desde el navegador. ExcelJS (~1 MB) se carga bajo
// demanda: solo quien pulsa "Descargar Excel" lo baja.

import { construirLibro } from "../../../utils/rrhh/construirLibro";
import { resumenRevision, PARAMETROS_POR_DEFECTO } from "../../../utils/rrhh/resolverCodigos";
import { NOMBRES_MES } from "../../../utils/rrhh/calendario";

async function cargarLogo(url) {
  try {
    const r = await fetch(url);
    return r.ok ? await r.arrayBuffer() : null;
  } catch { return null; }   // sin logo el reporte sigue siendo válido
}

export function nombreArchivoRRHH(reporte, sedeNombre) {
  const limpio = (s) => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^A-Za-z0-9]+/g, "_").replace(/^_|_$/g, "").toUpperCase();
  const tipo = reporte.tipo === "ADMINISTRATIVO" ? "ADMINISTRATIVOS" : "DOCENTES";
  return ["ASISTENCIA_RRHH", tipo, limpio(sedeNombre || reporte.sede_id), limpio(reporte.programa) || "TODOS", NOMBRES_MES[reporte.mes - 1], reporte.anio].join("_") + ".xlsx";
}

export async function descargarExcelRRHH({ reporte, filas, dias, feriados, sedeNombre }) {
  const [{ default: ExcelJS }, gobierno, bicentenario] = await Promise.all([
    import("exceljs"), cargarLogo("/rrhh/logo-gobierno.png"), cargarLogo("/rrhh/logo-bicentenario.png"),
  ]);
  const generado = new Date(reporte.generado_en).toLocaleString("es-VE", { timeZone: "America/Caracas", hour12: false });
  const wb = construirLibro(ExcelJS, {
    reporte: {
      sede: reporte.sede_id, sedeNombre, tipo: reporte.tipo, programa: reporte.programa, anio: reporte.anio, mes: reporte.mes, lapso: reporte.lapso,
      estado: reporte.estado, generadoEn: generado, observaciones: reporte.observaciones,
      elaborado: { nombre: reporte.elaborado_nombre, cargo: reporte.elaborado_cargo },
      autorizado: { nombre: reporte.autorizado_nombre, cargo: reporte.autorizado_cargo },
      confirmado: { nombre: reporte.confirmado_nombre },
    },
    filas, dias, feriados, resumen: resumenRevision(filas),
    advertencias: reporte.advertencias || {},
    huella: reporte.huella || null,            // antes de autorizar no se imprime una huella provisoria
    parametros: { ...PARAMETROS_POR_DEFECTO, ...(reporte.parametros || {}) },
    logos: { gobierno, bicentenario },
  });
  const buf = await wb.xlsx.writeBuffer();
  const url = URL.createObjectURL(new Blob([buf], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
  const a = document.createElement("a");
  a.href = url; a.download = nombreArchivoRRHH(reporte, sedeNombre);
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
