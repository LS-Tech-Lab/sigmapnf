// Orquestador del libro Excel RRHH + hojas ESTADISTICAS / VERIFICACION / INSTRUCTIVO.
// Ver libroRRHH.js para las hojas RESUMEN y la nota sobre inyectar ExcelJS.

import { CODIGOS } from "./codigos.js";
import { NOMBRES_MES } from "./calendario.js";
import { esSinCedula } from "./cedula.js";
import { textoChoque } from "./admin.js";
import {
  hojaResumen, layoutResumen, letraColumna, cedulaParaCelda, estilo, fusionar,
  AZUL, AZUL_OSC, GRIS, AMARILLO, CELESTE, VERDE, ROJO, bordeFino, bordeMedio, COL_DIA_1,
  INSTRUCTIVO_CAMPOS, INSTRUCTIVO_NORMAS, CORREO_RRHH, DIA_LIMITE_ENTREGA,
} from "./libroRRHH.js";

const ETIQUETA_ESTADO = {
  BORRADOR: "BORRADOR (sin revisar)", EN_REVISION: "EN REVISIÓN", LISTO: "LISTO PARA AUTORIZAR",
  AUTORIZADO: "AUTORIZADO", ENVIADO: "ENVIADO A RRHH", CONFIRMADO: "CONFIRMADO POR RRHH",
};
export const etiquetaEstado = (e) => ETIQUETA_ESTADO[e] || e;

const dd = (iso) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;

// ── ESTADISTICAS ────────────────────────────────────────────────────────────
function hojaEstadisticas(wb, ctx) {
  const { filas, dias, meta, horasJornada } = ctx;
  const ws = wb.addWorksheet("ESTADISTICAS", {
    pageSetup: { orientation: "landscape", paperSize: 1, fitToPage: true, fitToWidth: 1, fitToHeight: 0 },
  });
  const nCod = CODIGOS.length;                 // 23 → columnas D..Z
  const colCod = (cod) => 4 + CODIGOS.findIndex(c => c.codigo === cod);
  const L = (cod) => letraColumna(colCod(cod));
  const ultima = 3 + nCod;

  ws.getColumn(1).width = 5; ws.getColumn(2).width = 13; ws.getColumn(3).width = 36;
  for (let c = 4; c <= ultima; c++) ws.getColumn(c).width = 6.2;

  fusionar(ws, `A1:${letraColumna(ultima)}1`, "INDICADORES ESTADÍSTICOS DE ASISTENCIA", { bold: true, size: 14, color: AZUL_OSC });
  const cab = [["A3:C3", "A4:C4", "SEDE", meta.sede], [`D3:J3`, `D4:J4`, "PROGRAMA O DEPENDENCIA", meta.programa],
               [`K3:Q3`, `K4:Q4`, "PERIODO", meta.lapso || String(meta.anio)], [`R3:${letraColumna(ultima)}3`, `R4:${letraColumna(ultima)}4`, "MES", meta.mesNombre]];
  for (const [e, v, t, val] of cab) {
    fusionar(ws, e, t, { bold: true, color: "FFFFFFFF", fill: AZUL });
    fusionar(ws, v, val, { bold: true, border: bordeFino });
  }

  // Encabezados: fila 6 = código, fila 7 = nombre (rotado)
  ws.getRow(7).height = 150;
  fusionar(ws, "A6:A7", "N°", { bold: true, color: "FFFFFFFF", fill: AZUL, border: bordeMedio });
  fusionar(ws, "B6:B7", "C.I", { bold: true, color: "FFFFFFFF", fill: AZUL, border: bordeMedio });
  fusionar(ws, "C6:C7", "APELLIDOS Y NOMBRES", { bold: true, color: "FFFFFFFF", fill: AZUL, border: bordeMedio });
  CODIGOS.forEach((c, i) => {
    const a = ws.getCell(6, 4 + i); a.value = c.codigo; estilo(a, { bold: true, color: "FFFFFFFF", fill: AZUL, border: bordeFino, size: 9 });
    const b = ws.getCell(7, 4 + i); b.value = c.nombre; estilo(b, { size: 8, border: bordeFino, wrap: true, fill: GRIS });
    b.alignment = { horizontal: "center", vertical: "bottom", textRotation: 90, wrapText: true };
  });

  const R0 = 8;
  const rDatosFin = R0 + Math.max(filas.length, 1) - 1;
  filas.forEach((f, i) => {
    const r = R0 + i;
    const hoja = "RESUMEN";
    const rr = 12 + i;
    const lastL = letraColumna(COL_DIA_1 + dias.length - 1);
    estilo(ws.getCell(r, 1), { border: bordeFino }); ws.getCell(r, 1).value = i + 1;
    estilo(ws.getCell(r, 2), { border: bordeFino }); ws.getCell(r, 2).value = { formula: `${hoja}!B${rr}` }; ws.getCell(r, 2).numFmt = "0";
    estilo(ws.getCell(r, 3), { border: bordeFino, align: "left", size: 9 }); ws.getCell(r, 3).value = { formula: `${hoja}!C${rr}` };
    CODIGOS.forEach((c, j) => {
      const cell = ws.getCell(r, 4 + j);
      cell.value = { formula: `COUNTIF(${hoja}!$J${rr}:$${lastL}${rr},"${c.codigo}")` };
      estilo(cell, { border: bordeFino, size: 9 });
    });
  });
  const rTot = rDatosFin + 1;
  fusionar(ws, `A${rTot}:C${rTot}`, "TOTAL", { bold: true, fill: GRIS, border: bordeMedio });
  CODIGOS.forEach((c, j) => {
    const cell = ws.getCell(rTot, 4 + j);
    cell.value = { formula: `SUM(${letraColumna(4 + j)}${R0}:${letraColumna(4 + j)}${rDatosFin})` };
    estilo(cell, { bold: true, fill: GRIS, border: bordeMedio, size: 9 });
  });

  // ── RESUMEN ESTADÍSTICO (mismas definiciones que estadisticas.js) ──
  let r = rTot + 3;
  fusionar(ws, `B${r}:H${r}`, "RESUMEN ESTADÍSTICO", { bold: true, size: 12, color: AZUL_OSC, align: "left" });
  r += 1;
  const lastL = letraColumna(COL_DIA_1 + dias.length - 1);
  const T = (cod) => `${L(cod)}${rTot}`;
  const justif = CODIGOS.filter(c => c.grupo === "justificada").map(c => T(c.codigo)).join("+");
  const filaRes = (etiqueta, formulaOValor, { fmt = "#,##0", unidad = "", input = false, nota = "" } = {}) => {
    fusionar(ws, `B${r}:G${r}`, etiqueta, { bold: true, align: "left", border: bordeFino, size: 10 });
    const c = ws.getCell(`H${r}`);
    c.value = typeof formulaOValor === "string" ? { formula: formulaOValor } : formulaOValor;
    c.numFmt = fmt;
    estilo(c, { bold: true, border: bordeFino, ...(input ? { color: "FF0000FF", fill: "FFFFFF00" } : {}) });
    if (unidad) { const u = ws.getCell(`I${r}`); u.value = unidad; estilo(u, { align: "left", size: 9 }); }
    if (nota) c.note = { texts: [{ text: nota }] };
    r += 1;
    return `$H$${r - 1}`;
  };
  const jornada = filaRes("HORAS POR JORNADA (editable)", horasJornada, { input: true, unidad: "horas/día",
    nota: "Supuesto del formato original (las fórmulas multiplicaban ×7). Está en una celda para poder cambiarla." });
  const diasLab = filaRes("DÍAS LABORABLES", `COUNT(RESUMEN!$J$11:$${lastL}$11)-RESUMEN!$D$${layoutResumen(filas.length).dnl}`);
  const personal = filaRes("PERSONAL ADSCRITO", `COUNTA(C${R0}:C${rDatosFin})`);
  const horasLab = filaRes("HORAS LABORABLES", `${diasLab}*${jornada}*${personal}`, { unidad: "horas" });
  r += 1;
  const normales = filaRes("ASISTENCIAS NORMALES (N + 01 a 04)", `${T("N")}+${T("01")}+${T("02")}+${T("03")}+${T("04")}`);
  filaRes("   en horas", `${normales}*${jornada}`, { unidad: "horas" });
  const just = filaRes("AUSENCIAS JUSTIFICADAS (06 a 18 y 20)", justif);
  const hJust = filaRes("   en horas", `${just}*${jornada}`, { unidad: "horas" });
  const inj = filaRes("AUSENCIAS INJUSTIFICADAS (05)", T("05"));
  const hInj = filaRes("   en horas", `${inj}*${jornada}`, { unidad: "horas" });
  r += 1;
  filaRes("AUSENTISMO LABORAL INVOLUNTARIO", `IF(${horasLab}=0,0,${hJust}/${horasLab})`, { fmt: "0.0%" });
  filaRes("AUSENTISMO LABORAL VOLUNTARIO", `IF(${horasLab}=0,0,${hInj}/${horasLab})`, { fmt: "0.0%" });
  filaRes("AUSENCIA POR REPOSOS MÉDICOS (20)", T("20"));
  ws.views = [{ state: "frozen", xSplit: 3, ySplit: 7 }];
  return ws;
}

// ── VERIFICACION ────────────────────────────────────────────────────────────
export function anexosRequeridos(filas, dias) {
  const defs = [
    ["06", "Soporte de la inasistencia justificada"],
    ["05", "Oficio avalando las faltas (inasistencia injustificada)"],
    ["20", "Reposo médico (consignar ante la dependencia; el Jefe lo remite a RRHH)"],
  ];
  const out = [];
  for (const f of filas) for (const [cod, anexo] of defs) {
    const fechas = dias.filter(d => f.celdas[d.fecha]?.codigo === cod).map(d => d.fecha);
    if (fechas.length) out.push({ cedula: f.cedula, nombre: f.nombre, codigo: cod, anexo, fechas });
  }
  return out;
}

function hojaVerificacion(wb, ctx) {
  const { filas, dias, meta, huella, resumen } = ctx;
  const ws = wb.addWorksheet("VERIFICACION", { pageSetup: { orientation: "landscape", paperSize: 1, fitToPage: true, fitToWidth: 1, fitToHeight: 0 } });
  [5, 13, 34, 12, 11, 11, 15, 58, 22, 18, 30].forEach((w, i) => { ws.getColumn(i + 1).width = w; });
  fusionar(ws, "A1:K1", "VERIFICACIÓN DEL REPORTE", { bold: true, size: 14, color: AZUL_OSC, align: "left" });

  const limite = (() => { const m = meta.mes === 12 ? 1 : meta.mes + 1; const a = meta.mes === 12 ? meta.anio + 1 : meta.anio; return `${String(DIA_LIMITE_ENTREGA).padStart(2, "0")}/${String(m).padStart(2, "0")}/${a}`; })();
  const kv = [
    ["Tipo de reporte", meta.tipo === "ADMINISTRATIVO" ? "PERSONAL ADMINISTRATIVO" : "PERSONAL DOCENTE"],
    ["Estado", etiquetaEstado(meta.estado)],
    ["Generado", meta.generadoEn],
    ["Fecha límite de entrega a RRHH", `${limite} (los ${DIA_LIMITE_ENTREGA} primeros días del mes, sin excepción)`],
    ["Correo único de envío", CORREO_RRHH],
    ["Celdas con código", `${resumen.total}  (automáticas: ${resumen.auto} = ${resumen.pctAuto}% · revisadas: ${resumen.revisadas} · pendientes: ${resumen.pendientes})`],
    ["Huella SHA-256", huella || "(se calcula al autorizar)"],
    ["Parámetros usados", `Tolerancia de entrada ${meta.parametros.tolEntradaMin} min · de salida ${meta.parametros.tolSalidaMin} min · salida obligatoria: ${meta.parametros.exigirSalida ? "sí" : "no"} · jornada ${meta.parametros.horasJornada} h`],
  ];
  kv.forEach(([k, v], i) => {
    const r = 3 + i;
    fusionar(ws, `A${r}:C${r}`, k, { bold: true, align: "left", fill: GRIS, border: bordeFino });
    fusionar(ws, `D${r}:K${r}`, v, { align: "left", border: bordeFino, wrap: true });
  });

  let r = 3 + kv.length + 2;

  // Avisos sobre los DATOS DE ENTRADA (no son excepciones de una celda)
  fusionar(ws, `A${r}:K${r}`, "AVISOS SOBRE LOS DATOS  (revíselos antes de autorizar)", { bold: true, size: 11, color: "FFFFFFFF", fill: ROJO, align: "left" });
  r += 1;
  const av = ctx.advertencias || {};
  const fd = (iso) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
  const avisos = [];
  if (av.diasSinRegistros?.length) {
    avisos.push([`Días hábiles SIN NINGÚN registro QR: ${av.diasSinRegistros.length} de ${av.totalDiasHabiles}`,
      `${av.diasSinRegistros.map(fd).join(", ")}. Esos días quedaron EN BLANCO: cuando nadie escanea en toda la sede, el sistema no puede saber si hubo clases, así que no infiere inasistencias. Si fueron días de suspensión, regístrelos como día no laborable; si no, complete las celdas a mano.`]);
  }
  if (av.sinCedula?.length) {
    avisos.push([`Docentes SIN CÉDULA: ${av.sinCedula.length}`, `${av.sinCedula.map(x => x.nombre + (x.sugerida ? ` → sugerida ${x.sugerida.cedula} (${x.sugerida.registros} reg. QR)` : "")).join("; ")}. No pueden marcar asistencia por QR; sus días están en blanco. Vincule la cédula en Docentes (las sugeridas son lo que la persona tecleó al escanear: confírmelas) y regenere el reporte.`]);
  }
  if (av.sinHorario?.length) {
    avisos.push([`Administrativos SIN HORARIO: ${av.sinHorario.length}`, `${av.sinHorario.map(x => x.nombre).join("; ")}. No tienen ningún bloque administrativo definido en este período: su fila está en blanco. Defina su horario y regenere el reporte.`]);
  }
  if (av.horarioHeredado?.length) {
    avisos.push([`Administrativos con horario de un trimestre ANTERIOR: ${av.horarioHeredado.length}`, `${av.horarioHeredado.map(x => `${x.nombre} (usa el de ${x.de}; falta el de ${x.para})`).join("; ")}. Todavía no se les definió el horario del trimestre en curso, así que se evaluó con el último que tenían. Defínalo y regenere el reporte. Es solo un aviso.`]);
  }
  if (av.choquesHorario?.length) {
    const max = 15, lista = av.choquesHorario.slice(0, max).map(textoChoque).join(" | ");
    avisos.push([`Choques horario administrativo / clases: ${av.choquesHorario.length}`, `${lista}${av.choquesHorario.length > max ? ` | …y ${av.choquesHorario.length - max} más` : ""}. Es solo una advertencia: no impide autorizar, pero la persona no puede estar en dos sitios a la vez.`]);
  }
  if (av.scansHuerfanos?.length) {
    avisos.push([`Registros QR con cédula DESCONOCIDA: ${av.scansHuerfanos.length}`, `${av.scansHuerfanos.map(x => `${x.cedula}${x.nombre ? ` (${x.nombre})` : ""} · ${x.dias.map(fd).join(", ")}`).join("; ")}. Pueden ser errores de tecleo: esa persona figuraría ausente aunque haya venido.`]);
  }
  if (!avisos.length) avisos.push(["Sin avisos", "Todos los días tienen registros QR y todo el personal tiene cédula."]);
  for (const [k, v] of avisos) {
    fusionar(ws, `A${r}:C${r}`, k, { bold: true, align: "left", fill: AMARILLO, border: bordeFino, wrap: true });
    fusionar(ws, `D${r}:K${r}`, v, { align: "left", border: bordeFino, wrap: true, size: 9 });
    ws.getRow(r).height = Math.max(30, Math.ceil(v.length / 120) * 14);
    r += 1;
  }
  r += 1;
  fusionar(ws, `A${r}:K${r}`, "A. EXCEPCIONES Y REVISIONES  (solo esto requiere la mirada de una persona)", { bold: true, size: 11, color: "FFFFFFFF", fill: AZUL, align: "left" });
  r += 1;
  ["N°", "C.I", "APELLIDOS Y NOMBRES", "FECHA", "AUTOMÁTICO", "FINAL", "ESTADO", "MOTIVO", "REVISADO POR", "FECHA REVISIÓN", "NOTA"]
    .forEach((t, i) => { const c = ws.getCell(r, i + 1); c.value = t; estilo(c, { bold: true, fill: GRIS, border: bordeFino, size: 9, wrap: true }); });
  r += 1;
  let n = 0;
  for (const f of filas) for (const d of dias) {
    const c = f.celdas[d.fecha];
    if (!c || !c.requiereRevision) continue;
    n++;
    const estado = c.revisadoPor ? (c.codigo !== c.codigoAuto ? "CORREGIDA" : "CONFIRMADA") : "PENDIENTE";
    const vals = [n, f.sinCedula ? "SIN C.I." : cedulaParaCelda(f.cedula), f.nombre, dd(d.fecha), c.codigoAuto ?? "", c.codigo ?? "", estado, c.motivo || "", c.revisadoPor || "", c.revisadoEn ? dd(c.revisadoEn.slice(0, 10)) : "", c.nota || ""];
    vals.forEach((v, i) => {
      const cell = ws.getCell(r, i + 1); cell.value = v; estilo(cell, { border: bordeFino, size: 9, align: i === 2 || i === 7 || i === 10 ? "left" : "center", wrap: i === 7 || i === 10 });
      if (i === 1) cell.numFmt = "0";
    });
    ws.getCell(r, 7).fill = { type: "pattern", pattern: "solid", fgColor: { argb: estado === "PENDIENTE" ? AMARILLO : estado === "CORREGIDA" ? CELESTE : VERDE } };
    r++;
  }
  if (n === 0) { fusionar(ws, `A${r}:K${r}`, "Sin excepciones: todos los códigos se resolvieron automáticamente a partir de los registros QR, el calendario y las novedades.", { italic: true, align: "left", border: bordeFino }); r++; }

  r += 2;
  fusionar(ws, `A${r}:K${r}`, "B. ANEXOS REQUERIDOS POR EL INSTRUCTIVO  (marcar al consignar)", { bold: true, size: 11, color: "FFFFFFFF", fill: AZUL, align: "left" });
  r += 1;
  ["N°", "C.I", "APELLIDOS Y NOMBRES", "CÓDIGO", "DÍAS", "", "", "ANEXO QUE DEBE CONSIGNARSE", "FECHAS", "¿ENTREGADO?", ""]
    .forEach((t, i) => { const c = ws.getCell(r, i + 1); c.value = t; estilo(c, { bold: true, fill: GRIS, border: bordeFino, size: 9, wrap: true }); });
  r += 1;
  const anexos = anexosRequeridos(filas, dias);
  anexos.forEach((a, i) => {
    const vals = [i + 1, esSinCedula(a.cedula) ? "SIN C.I." : cedulaParaCelda(a.cedula), a.nombre, a.codigo, a.fechas.length, "", "", a.anexo, a.fechas.map(f => f.slice(8)).join(", "), "☐", ""];
    vals.forEach((v, k) => { const cell = ws.getCell(r, k + 1); cell.value = v; estilo(cell, { border: bordeFino, size: 9, align: k === 2 || k === 7 ? "left" : "center", wrap: k === 7 || k === 8 }); if (k === 1) cell.numFmt = "0"; });
    r++;
  });
  if (!anexos.length) { fusionar(ws, `A${r}:K${r}`, "No se requieren anexos este mes (no hay códigos 05, 06 ni 20).", { italic: true, align: "left", border: bordeFino }); r++; }

  r += 2;
  fusionar(ws, `A${r}:K${r}`, "Cómo verificar manualmente: (1) cada celda amarilla de RESUMEN trae una nota con el motivo; (2) corrija el código desde la lista desplegable y ESTADISTICAS se recalcula sola; (3) compare la huella impresa al pie de cada hoja con la de este cuadro.", { size: 9, italic: true, align: "left", wrap: true });
  ws.getRow(r).height = 30;
  return ws;
}

// ── INSTRUCTIVO ─────────────────────────────────────────────────────────────
function hojaInstructivo(wb) {
  const ws = wb.addWorksheet("INSTRUCTIVO DE LLENADO", { pageSetup: { orientation: "landscape", paperSize: 1, fitToPage: true, fitToWidth: 1, fitToHeight: 1 } });
  ws.getColumn(1).width = 30; ws.getColumn(2).width = 110;
  fusionar(ws, "A1:B1", "INSTRUCTIVO DE LLENADO", { bold: true, size: 16, color: AZUL_OSC });
  fusionar(ws, "A2:B2", "CONTROL DE ASISTENCIA", { bold: true, size: 12 });
  let r = 4;
  for (const [campo, desc] of INSTRUCTIVO_CAMPOS) {
    const a = ws.getCell(r, 1); a.value = campo; estilo(a, { bold: true, align: "left", fill: GRIS, border: bordeFino, wrap: true });
    const b = ws.getCell(r, 2); b.value = desc; estilo(b, { align: "left", border: bordeFino, wrap: true });
    ws.getRow(r).height = desc.length > 110 ? 30 : 16.5;
    r++;
  }
  r += 1;
  fusionar(ws, `A${r}:B${r}`, "NORMAS PARA LA ASISTENCIA", { bold: true, size: 12, color: "FFFFFFFF", fill: AZUL, align: "left" });
  r++;
  for (const n of INSTRUCTIVO_NORMAS) {
    fusionar(ws, `A${r}:B${r}`, `•  ${n}`, { align: "left", wrap: true });
    ws.getRow(r).height = n.length > 120 ? 30 : 16.5;
    r++;
  }
  return ws;
}

// ── Orquestador ─────────────────────────────────────────────────────────────
/**
 * @param {object} ExcelJS  módulo exceljs (inyectado)
 * @param {object} d        { reporte, filas, dias, feriados, resumen, huella, logos, parametros }
 */
export function construirLibro(ExcelJS, d) {
  const { reporte, filas, dias, feriados = [], resumen, huella = null, logos = {}, parametros, advertencias = {} } = d;
  const wb = new ExcelJS.Workbook();
  wb.creator = "SIGMA PNF"; wb.title = `Control de asistencia ${NOMBRES_MES[reporte.mes - 1]} ${reporte.anio}`;

  const meta = {
    sede: (reporte.sedeNombre || reporte.sede || "").toUpperCase(),
    programa: (reporte.programa || "TODOS LOS PROGRAMAS").toUpperCase(),
    extension: (reporte.extension || reporte.sedeNombre || reporte.sede || "").toUpperCase(),
    anio: reporte.anio, mes: reporte.mes, mesNombre: NOMBRES_MES[reporte.mes - 1], lapso: reporte.lapso || "",
    tipo: reporte.tipo || "DOCENTE", estado: reporte.estado, estadoEtiqueta: etiquetaEstado(reporte.estado),
    generadoEn: reporte.generadoEn, observaciones: reporte.observaciones || "", parametros,
  };
  const feriadosMes = feriados.filter(f => dias.some(x => x.fecha === f.fecha));
  const firmas = { elaborado: reporte.elaborado, autorizado: reporte.autorizado, confirmado: reporte.confirmado };
  const ctx = { filas, dias, meta, huella, resumen, logos, feriadosMes, firmas, advertencias, horasJornada: parametros.horasJornada };

  hojaInstructivo(wb);
  hojaResumen(wb, ctx, filas);           // UNA sola hoja con todo el personal
  hojaEstadisticas(wb, ctx);
  hojaVerificacion(wb, ctx);
  return wb;
}
