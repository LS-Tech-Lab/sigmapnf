// Constructor del libro Excel del formato "Control de Asistencia" de RRHH.
//
// `ExcelJS` se INYECTA (no se importa acá) para que el mismo código corra:
//   · en el navegador  → exportRRHH.js hace `await import("exceljs")` (carga diferida,
//                        no engorda el bundle principal),
//   · en Node          → tests y la función serverless del cron.
//
// Hojas generadas:
//   INSTRUCTIVO DE LLENADO  texto oficial, idéntico al original
//   RESUMEN, RESUMEN (2)…   14 personas por hoja, membrete/leyenda/firmas en CADA hoja
//   ESTADISTICAS            fórmulas vivas (COUNTIF) sobre todas las hojas RESUMEN
//   VERIFICACION            bandeja de excepciones + anexos requeridos + huella
//
// Verificación manual: todo número de ESTADISTICAS y de la leyenda son FÓRMULAS.
// Quien revise puede corregir una celda de día en Excel (la lista desplegable solo
// admite códigos válidos) y las estadísticas se recalculan solas.

import { CODIGOS, normalizarCodigo } from "./codigos.js";
import { NOMBRES_MES } from "./calendario.js";
import { INSTRUCTIVO_CAMPOS, INSTRUCTIVO_NORMAS, CORREO_RRHH, DIA_LIMITE_ENTREGA } from "./instructivo.js";
import { huellaCorta } from "./huella.js";

const FILA_PRIMERA = 12;
const FONT = "Arial";
const AZUL = "FF3A78B5", AZUL_OSC = "FF1F4E79", GRIS = "FFF2F2F2", ROJO = "FFC00000";
const AMARILLO = "FFFFF2CC", CELESTE = "FFDDEBF7", VERDE = "FFE2EFDA";

const fino = { style: "thin", color: { argb: "FF7F7F7F" } };
const medio = { style: "medium", color: { argb: "FF000000" } };
const bordeFino = { top: fino, left: fino, bottom: fino, right: fino };
const bordeMedio = { top: medio, left: medio, bottom: medio, right: medio };

// Índice de columna (1-based) → letras. 10 → "J".
export function letraColumna(n) {
  let s = "";
  while (n > 0) { const r = (n - 1) % 26; s = String.fromCharCode(65 + r) + s; n = Math.floor((n - 1) / 26); }
  return s;
}
const COL_DIA_1 = 10; // J


/** "V-12345678" → 12345678 (número, como el original); "E-123" se deja como texto. */
export function cedulaParaCelda(ced) {
  const limpia = String(ced ?? "").replace(/^V-?/i, "").replace(/[.\s]/g, "");
  return /^\d+$/.test(limpia) ? Number(limpia) : String(ced ?? "");
}

function estilo(cell, { bold = false, size = 10, color, fill, align = "center", valign = "middle", wrap = false, shrink = false, border, italic = false, indent = 0 } = {}) {
  cell.font = { name: FONT, size, bold, italic, ...(color ? { color: { argb: color } } : {}) };
  cell.alignment = { horizontal: align, vertical: valign, wrapText: wrap, shrinkToFit: shrink, ...(indent ? { indent } : {}) };
  if (fill) cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: fill } };
  if (border) cell.border = border;
}

function fusionar(ws, rango, valor, st = {}) {
  ws.mergeCells(rango);
  const c = ws.getCell(rango.split(":")[0]);
  if (valor !== undefined) c.value = valor;
  estilo(c, st);
  return c;
}

function bordearRango(ws, r1, c1, r2, c2, borde = bordeFino) {
  for (let r = r1; r <= r2; r++) for (let c = c1; c <= c2; c++) ws.getCell(r, c).border = borde;
}

// ── Membrete: logo Gobierno | Ministerio | Universidad | Bicentenario ─────────
function membrete(wb, ws, logos, ultimaCol) {
  ws.getRow(1).height = 15; ws.getRow(2).height = 15; ws.getRow(3).height = 15; ws.getRow(4).height = 15;
  if (logos?.gobierno) {
    const id = wb.addImage({ buffer: logos.gobierno, extension: "png" });
    ws.addImage(id, { tl: { col: 0.15, row: 0.05 }, ext: { width: 120, height: 62 } });
  }
  // "Gobierno Bolivariano de Venezuela": cuadro de texto aparte en el original.
  ws.mergeCells("C1:D4");
  ws.getCell("C1").value = { richText: [
    { text: "Gobierno ", font: { name: FONT, size: 14, color: { argb: "FF595959" } } },
    { text: "Bolivariano", font: { name: FONT, size: 14, bold: true, color: { argb: "FF595959" } } },
    { text: "\nde Venezuela", font: { name: FONT, size: 14, color: { argb: "FF595959" } } },
  ] };
  ws.getCell("C1").alignment = { horizontal: "left", vertical: "middle", wrapText: true, indent: 1 };
  // Separadores verticales = bordes izquierdos de los cuadros de texto.
  fusionar(ws, "E1:I4", "", {});
  ws.getCell("E1").value = { richText: [
    { text: "Ministerio del Poder Popular\nPara la ", font: { name: FONT, size: 10, color: { argb: "FF595959" } } },
    { text: "Educación Universitaria", font: { name: FONT, size: 10, bold: true, color: { argb: "FF595959" } } },
  ] };
  ws.getCell("E1").alignment = { horizontal: "left", vertical: "middle", wrapText: true, indent: 1 };
  for (let r = 1; r <= 4; r++) ws.getCell(r, 5).border = { left: { style: "thin", color: { argb: "FF7F7F7F" } } };

  const colU = 10; // J
  const finU = Math.min(ultimaCol - 5, colU + 8);
  ws.mergeCells(1, colU, 4, finU);
  ws.getCell(1, colU).value = { richText: [
    { text: "Universidad Nacional Experimental\n", font: { name: FONT, size: 10, color: { argb: "FF595959" } } },
    { text: "Rafael María Baralt", font: { name: FONT, size: 10, bold: true, color: { argb: "FF595959" } } },
  ] };
  ws.getCell(1, colU).alignment = { horizontal: "left", vertical: "middle", wrapText: true, indent: 1 };
  for (let r = 1; r <= 4; r++) ws.getCell(r, colU).border = { left: { style: "thin", color: { argb: "FF7F7F7F" } } };

  if (logos?.bicentenario) {
    const id = wb.addImage({ buffer: logos.bicentenario, extension: "png" });
    ws.addImage(id, { tl: { col: ultimaCol - 7, row: 0.05 }, ext: { width: 120, height: 62 } });
  }
  // Línea roja bajo el membrete (como el original).
  for (let c = 1; c <= ultimaCol; c++) ws.getCell(4, c).border = { ...ws.getCell(4, c).border, bottom: { style: "medium", color: { argb: ROJO } } };
}

// ── Posiciones de la hoja RESUMEN ─────────────────────────────────────────────
// Todo el personal va en UNA sola hoja. La tabla mide max(14, n) filas (14 = tamaño del
// formato original); la leyenda, observaciones y firmas se desplazan debajo de ella con
// las mismas distancias relativas que en el original (donde la tabla termina en la fila 25).
export const FILAS_MINIMAS = 14;
export function layoutResumen(nFilas) {
  const R = Math.max(FILAS_MINIMAS, nFilas);
  const primera = FILA_PRIMERA, ultima = FILA_PRIMERA + R - 1;
  const ley = ultima + 2;                 // original: 27
  return {
    R, primera, ultima,
    leyTitulo: ley, leyHdr: ley + 1, leyIni: ley + 2,
    dnl: ley + 11,                        // 38 · CANTIDAD DE DIAS NO LABORABLES
    obs: ley + 13,                        // 40–42 · OBSERVACIONES
    firmaEt: ley + 16, firmaNom: ley + 17, firmaCargo: ley + 18, // 43–45
    selloIni: ley + 17, selloFin: ley + 19,                      // 44–46
    pie: ley + 20,                        // 47
  };
}

// ── La hoja RESUMEN (todo el personal) ────────────────────────────────────────
function hojaResumen(wb, ctx, filasHoja) {
  const { dias, logos, meta, huella, feriadosMes, firmas } = ctx;
  const n = dias.length;
  const L = layoutResumen(filasHoja.length);
  const ultimaCol = COL_DIA_1 + n - 1;          // J + n − 1
  const lastL = letraColumna(ultimaCol);
  const ws = wb.addWorksheet("RESUMEN", {
    pageSetup: { orientation: "landscape", paperSize: 1, fitToPage: true, fitToWidth: 1, fitToHeight: 0,
                 margins: { left: 0.4, right: 0.4, top: 0.4, bottom: 0.5, header: 0.2, footer: 0.2 } },
    properties: { defaultRowHeight: 15.75 },
  });
  ws.pageSetup.printArea = `A1:${lastL}${L.pie}`;
  ws.pageSetup.printTitlesRow = "10:11";          // la cabecera de la tabla se repite en cada página

  const anchos = { A: 5.1, B: 12.7, C: 32.7, D: 15.3, E: 5.4, F: 18.4, G: 22.3, H: 5.3, I: 16.9 };
  Object.entries(anchos).forEach(([k, v]) => { ws.getColumn(k).width = v; });
  for (let c = COL_DIA_1; c <= ultimaCol; c++) ws.getColumn(c).width = 4.6;

  membrete(wb, ws, logos, ultimaCol);

  // Título
  ws.getRow(5).height = 39;
  fusionar(ws, `A5:${lastL}5`, "CONTROL DE ASISTENCIA ", { bold: true, size: 16, color: AZUL_OSC });

  // Encabezado de identificación (fila 7 etiquetas / fila 8 valores)
  const cab = [
    ["B7:D7", "B8:D8", "SEDE", meta.sede],
    ["E7:I7", "E8:I8", "PROGRAMA O DEPENDENCIA", meta.programa],
    [`J7:R7`, `J8:R8`, "EXTENSIÓN", meta.extension],
    [`S7:X7`, `S8:X8`, "AÑO / PERIODO", `${meta.anio}${meta.lapso ? ` · ${meta.lapso}` : ""}`],
    [`Y7:${lastL}7`, `Y8:${lastL}8`, "MES", meta.mesNombre],
  ];
  ws.getRow(8).height = 23.25;
  for (const [rEt, rVal, et, val] of cab) {
    fusionar(ws, rEt, et, { bold: true, color: "FFFFFFFF", fill: AZUL });
    fusionar(ws, rVal, val, { bold: true, border: bordeFino });
  }

  // Encabezado de la tabla (filas 10–11)
  ws.getRow(10).height = 15.75; ws.getRow(11).height = 21;
  const encab = [["A10:A11", "N°"], ["B10:B11", "C.I"], ["C10:D11", "APELLIDOS Y NOMBRES"], ["E10:F11", "HORARIO"], ["G10:H11", "CARGO"], ["I10:I11", "CONDICIÓN"]];
  for (const [r, t] of encab) fusionar(ws, r, t, { bold: true, color: "FFFFFFFF", fill: AZUL, border: bordeMedio, wrap: true });
  dias.forEach((d, i) => {
    const col = COL_DIA_1 + i;
    const a = ws.getCell(10, col); a.value = d.letra; estilo(a, { bold: true, size: 9, color: "FFFFFFFF", fill: AZUL, border: bordeFino });
    const b = ws.getCell(11, col); b.value = d.dia;   estilo(b, { size: 9, border: bordeFino });
  });

  // Filas de datos
  const dv = { type: "list", allowBlank: true, showErrorMessage: true, errorStyle: "stop",
               errorTitle: "Código no válido", error: "Use solo N o los códigos 01 al 22 de la leyenda.",
               formulae: [`"${CODIGOS.map(c => c.codigo).join(",")}"`] };
  for (let k = 0; k < L.R; k++) {
    const r = L.primera + k;
    const f = filasHoja[k];
    ws.mergeCells(`C${r}:D${r}`); ws.mergeCells(`E${r}:F${r}`); ws.mergeCells(`G${r}:H${r}`);
    estilo(ws.getCell(`A${r}`), { bold: true, border: bordeFino }); ws.getCell(`A${r}`).value = k + 1;
    estilo(ws.getCell(`B${r}`), { border: bordeFino });
    estilo(ws.getCell(`C${r}`), { align: "left", border: bordeFino, shrink: true });
    estilo(ws.getCell(`E${r}`), { border: bordeFino });
    estilo(ws.getCell(`G${r}`), { border: bordeFino, shrink: true, size: 9 });
    estilo(ws.getCell(`I${r}`), { border: bordeFino });
    bordearRango(ws, r, 3, r, 9);
    if (f) {
      if (f.sinCedula) {                       // sin cédula: se muestra, pero marcado
        const c = ws.getCell(`B${r}`); c.value = "SIN C.I."; estilo(c, { bold: true, size: 8, color: ROJO, border: bordeFino });
        c.note = { texts: [{ text: "Este docente no tiene cédula registrada: no puede marcar asistencia por QR. Sus días quedan en blanco hasta completar el dato." }] };
      } else { ws.getCell(`B${r}`).value = cedulaParaCelda(f.cedula); ws.getCell(`B${r}`).numFmt = "0"; }
      ws.getCell(`C${r}`).value = f.nombre;
      ws.getCell(`E${r}`).value = f.horario || (f.sinHorario ? "SIN HORARIO" : "");
      if (f.sinHorario) { ws.getCell(`E${r}`).font = { name: FONT, size: 8, bold: true, color: { argb: ROJO } };
        ws.getCell(`E${r}`).note = { texts: [{ text: "Esta persona no tiene bloque administrativo definido en el período: sus días quedan en blanco hasta definir su horario." }] }; }
      ws.getCell(`G${r}`).value = f.cargo || "DOCENTE";
      ws.getCell(`I${r}`).value = f.condicion || "";
    }
    dias.forEach((d, i) => {
      const cell = ws.getCell(r, COL_DIA_1 + i);
      estilo(cell, { size: 11, border: bordeFino });
      cell.numFmt = "@";
      cell.dataValidation = dv;
      const c = f?.celdas?.[d.fecha];
      const cod = normalizarCodigo(c?.codigo);
      if (cod) cell.value = cod;
      if (c?.requiereRevision && !c.revisadoPor) {            // pendiente de revisión
        cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: AMARILLO } };
        if (c.motivo) cell.note = { texts: [{ text: `REQUIERE REVISIÓN\n${c.motivo}` }] };
      } else if (c?.origen === "MANUAL" || (c?.requiereRevision && c.revisadoPor)) { // corregida/confirmada a mano
        cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: CELESTE } };
        const quien = c.revisadoPor ? ` por ${c.revisadoPor}` : "";
        cell.note = { texts: [{ text: `REVISADA${quien}${c.codigoAuto && c.codigoAuto !== c.codigo ? `\nAutomático: ${c.codigoAuto}` : ""}${c.nota ? `\n${c.nota}` : ""}` }] };
      }
    });
  }

  // La leyenda, los días no laborables, las observaciones y las firmas van SIEMPRE juntos en
  // la última página impresa (si no, el bloque de firmas puede quedar solo, sin su leyenda).
  ws.getRow(L.leyTitulo - 1).addPageBreak();

  // ── Leyenda de códigos (3 bloques, con conteos por FÓRMULA sobre TODA la tabla) ──
  const rango = `$J$${L.primera}:$${lastL}$${L.ultima}`;
  fusionar(ws, `B${L.leyTitulo}:K${L.leyTitulo}`, "CÓDIGOS DE INDENTIFICACIÓN", { size: 12, align: "left" });
  const bloque = (colCod, colNom1, colNom2, colEst, codigos, esFusionCod) => {
    const hdr = L.leyHdr;
    if (esFusionCod) fusionar(ws, `${colCod}${hdr}:${letraColumna(colNom1 - 1)}${hdr}`, "COD", { bold: true, fill: GRIS, border: bordeFino });
    else { const c = ws.getCell(`${colCod}${hdr}`); c.value = "COD"; estilo(c, { bold: true, fill: GRIS, border: bordeFino }); }
    fusionar(ws, `${letraColumna(colNom1)}${hdr}:${letraColumna(colNom2)}${hdr}`, "NOMENCLATURA", { bold: true, fill: GRIS, border: bordeFino });
    const e = ws.getCell(`${colEst}${hdr}`); e.value = "EST"; estilo(e, { bold: true, fill: GRIS, border: bordeFino });
    codigos.forEach((cod, i) => {
      const r = hdr + 1 + i;
      const info = CODIGOS.find(c => c.codigo === cod);
      if (esFusionCod) fusionar(ws, `${colCod}${r}:${letraColumna(colNom1 - 1)}${r}`, cod === "N" ? "N." : cod, { size: 9, border: bordeFino });
      else { const c = ws.getCell(`${colCod}${r}`); c.value = cod === "N" ? "N." : cod; estilo(c, { size: 9, border: bordeFino }); }
      fusionar(ws, `${letraColumna(colNom1)}${r}:${letraColumna(colNom2)}${r}`, info.nombre, { size: 9, align: "left", border: bordeFino });
      const est = ws.getCell(`${colEst}${r}`);
      est.value = { formula: `COUNTIF(${rango},"${cod}")` }; estilo(est, { size: 9, border: bordeFino });
    });
  };
  bloque("A", 2, 3, "D", ["N", "01", "02", "03", "04", "05", "06"], false);
  bloque("H", 9, 13, "N", ["07", "08", "09", "10", "11", "12", "13"], false);
  bloque("Q", 19, 26, "AA", ["14", "15", "16", "17", "18", "19", "20", "21", "22"], true);

  // Días no laborables + observaciones
  fusionar(ws, `B${L.dnl}:C${L.dnl}`, "CANTIDAD DE DIAS NO LABORABLES", { size: 9, align: "left", border: bordeMedio });
  const dnl = ws.getCell(`D${L.dnl}`); dnl.value = feriadosMes.length; dnl.numFmt = "0";
  estilo(dnl, { bold: true, border: bordeMedio });
  dnl.note = { texts: [{ text: "Días hábiles (lun–vie) del mes que son feriado/no laborable según el calendario del sistema. Es un dato, no una fórmula: se puede corregir a mano." }] };

  fusionar(ws, `B${L.obs}:C${L.obs}`, "OBSERVACIONES:", { size: 10, align: "left", valign: "top" });
  const obs = [
    feriadosMes.length ? `Días no laborables: ${feriadosMes.map(f => `${f.fecha.slice(8)}/${f.fecha.slice(5, 7)} ${f.nombre} (${f.codigo})`).join("; ")}.` : "",
    meta.observaciones || "",
  ].filter(Boolean).join(" ");
  fusionar(ws, `D${L.obs}:${letraColumna(Math.min(ultimaCol, 29))}${L.obs + 2}`, obs, { size: 9, align: "left", valign: "top", wrap: true, border: bordeFino });

  // Sello + firmas
  fusionar(ws, `A${L.selloIni}:B${L.selloFin}`, "SELLO DEL\nPROGRAMA O\nDEPENDENCIA", { size: 9, color: "FFBFBFBF", wrap: true, border: { top: { style: "dashed" }, left: { style: "dashed" }, bottom: { style: "dashed" }, right: { style: "dashed" } } });
  fusionar(ws, `C${L.firmaEt}:E${L.firmaEt}`, "ELABORADO POR:", { size: 9, align: "left", indent: 1 });
  fusionar(ws, `I${L.firmaEt}:L${L.firmaEt}`, "AUTORIZADO POR:", { size: 9, align: "left" });
  fusionar(ws, `S${L.firmaEt}:V${L.firmaEt}`, "CONFIRMADO POR:", { size: 9, align: "left" });
  fusionar(ws, `C${L.firmaNom}:G${L.firmaNom}`, firmas.elaborado?.nombre || "", { size: 9, align: "left", indent: 1 });
  fusionar(ws, `C${L.firmaCargo}:G${L.firmaCargo}`, firmas.elaborado?.cargo || "", { size: 9, bold: true, align: "left", indent: 1 });
  fusionar(ws, `I${L.firmaNom}:O${L.firmaNom}`, firmas.autorizado?.nombre || "", { size: 9, align: "left" });
  fusionar(ws, `I${L.firmaCargo}:O${L.firmaCargo}`, firmas.autorizado?.cargo || "", { size: 9, bold: true, align: "left" });
  fusionar(ws, `S${L.firmaNom}:Z${L.firmaNom}`, firmas.confirmado?.nombre || "", { size: 9, align: "left" });

  // Pie con huella de integridad
  fusionar(ws, `A${L.pie}:${lastL}${L.pie}`,
    `Generado por SIGMA PNF · ${meta.generadoEn} · Huella de verificación: ${huellaCorta(huella)}` +
    ` · Estado: ${meta.estadoEtiqueta}`, { size: 8, color: "FF7F7F7F", italic: true, align: "right" });

  return ws;
}

export { hojaResumen, estilo, fusionar, bordearRango, FONT, AZUL, AZUL_OSC, GRIS, AMARILLO, CELESTE, VERDE, ROJO, bordeFino, bordeMedio, COL_DIA_1 };
export { NOMBRES_MES, INSTRUCTIVO_CAMPOS, INSTRUCTIVO_NORMAS, CORREO_RRHH, DIA_LIMITE_ENTREGA };
