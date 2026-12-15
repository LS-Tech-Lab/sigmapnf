// @vitest-environment node
import { describe, it, expect } from "vitest";
import ExcelJS from "exceljs";
import { diasLaborablesDelMes } from "./calendario.js";
import { construirMatriz, resumenRevision, PARAMETROS_POR_DEFECTO } from "./resolverCodigos.js";
import { construirLibro, anexosRequeridos } from "./construirLibro.js";
import { huellaReporte, lineasCanonicas } from "./huella.js";
import { construirPayload, hidratarReporte, lapsoDelMes, matrizDesdeDatosBase } from "./payload.js";
import { cedulaParaCelda, letraColumna, layoutResumen } from "./libroRRHH.js";
import { nombreArchivoRRHH } from "../../components/asistencias/ReporteRRHH/exportRRHH.js";

const dias = diasLaborablesDelMes(2026, 11);
const mk = (n) => Array.from({ length: n }, (_, i) => ({
  cedula: `V-${1000 + i}`, nombre: `PERSONA ${String(i).padStart(2, "0")}`, cargo: "DOCENTE", condicion: "ORDINARIO", horario: "MATUTINO",
  celdas: Object.fromEntries(dias.map(d => [d.fecha, { codigo: "N", codigoAuto: "N", requiereRevision: false, motivo: null, origen: "AUTO" }])),
}));
const reporte = { sede: "cabimas", sedeNombre: "Cabimas", programa: "PNF Informática", anio: 2026, mes: 11, lapso: "3-2026", estado: "EN_REVISION", generadoEn: "2026-12-01 06:00" };
const armar = (filas, extra = {}) => construirLibro(ExcelJS, { reporte, filas, dias, feriados: [], resumen: resumenRevision(filas), parametros: PARAMETROS_POR_DEFECTO, ...extra });

describe("libro Excel", () => {
  it("TODO el personal va en UNA sola hoja RESUMEN, sea 1, 14, 15 o 92 personas", () => {
    for (const n of [1, 14, 15, 92]) {
      expect(armar(mk(n)).worksheets.map(w => w.name)).toEqual(["INSTRUCTIVO DE LLENADO", "RESUMEN", "ESTADISTICAS", "VERIFICACION"]);
    }
  });
  it("con 92 personas la tabla crece y la leyenda, días no laborables y firmas bajan con ella", () => {
    const ws = armar(mk(92)).getWorksheet("RESUMEN");
    const L = layoutResumen(92);
    expect([L.primera, L.ultima, L.leyTitulo]).toEqual([12, 103, 105]);
    expect(ws.getCell("C103").value).toBe("PERSONA 91");
    expect(ws.getCell("C104").value).toBeNull();
    expect(ws.getCell(`B${L.leyTitulo}`).value).toBe("CÓDIGOS DE INDENTIFICACIÓN");
    expect(ws.getCell(`D${L.leyIni}`).value.formula).toBe('COUNTIF($J$12:$AD$103,"N")');   // cuenta a las 92
    expect(ws.getCell(`B${L.dnl}`).value).toBe("CANTIDAD DE DIAS NO LABORABLES");
    expect(ws.getCell(`C${L.firmaEt}`).value).toBe("ELABORADO POR:");
    expect(ws.getCell(`A${L.pie}`).value).toContain("Generado por SIGMA PNF");
  });
  it("hasta 14 personas conserva EXACTAMENTE las posiciones del formato original (leyenda en 27, días no laborables en 38)", () => {
    const L = layoutResumen(3);
    expect([L.leyTitulo, L.leyHdr, L.leyIni, L.dnl, L.obs, L.firmaEt, L.pie]).toEqual([27, 28, 29, 38, 40, 43, 47]);
  });
  it("la cabecera de la tabla se repite en cada página impresa", () => {
    expect(armar(mk(92)).getWorksheet("RESUMEN").pageSetup.printTitlesRow).toBe("10:11");
  });
  it("ESTADISTICAS cuenta las 92 personas desde la hoja única y usa la fila correcta de días no laborables", () => {
    const wb = armar(mk(92)); const es = wb.getWorksheet("ESTADISTICAS");
    expect(es.getCell("D99").value.formula).toBe('COUNTIF(RESUMEN!$J103:$AD103,"N")');   // persona 92 → fila 8+91
    let formulaDias = null; es.eachRow(r => r.eachCell(c => { if (c.value?.formula?.includes("RESUMEN!$D$")) formulaDias = c.value.formula; }));
    expect(formulaDias).toBe("COUNT(RESUMEN!$J$11:$AD$11)-RESUMEN!$D$116");
  });
  it("docente sin cédula: se muestra marcado «SIN C.I.» en vez de un número", () => {
    const filas = mk(2); filas[1].sinCedula = true; filas[1].cedula = "SIN-CI-9";
    const ws = armar(filas).getWorksheet("RESUMEN");
    expect(ws.getCell("B13").value).toBe("SIN C.I.");
    expect(ws.getCell("B12").value).toBe(1000);
  });
  it("VERIFICACION lista los avisos de datos (días sin registros, sin cédula, escaneos huérfanos)", () => {
    const av = { diasSinRegistros: ["2026-11-02", "2026-11-03"], totalDiasHabiles: 20, sinCedula: [{ id: 1, nombre: "LUIS SOLORZANO" }],
                 scansHuerfanos: [{ cedula: "999", nombre: "TECLEO", dias: ["2026-11-05"] }] };
    const ws = armar(mk(2), { advertencias: av }).getWorksheet("VERIFICACION");
    const t = []; ws.eachRow(r => r.eachCell(c => t.push(String(c.value))));
    const todo = t.join("\n");
    expect(todo).toContain("Días hábiles SIN NINGÚN registro QR: 2 de 20");
    expect(todo).toContain("LUIS SOLORZANO");
    expect(todo).toContain("999 (TECLEO)");
    expect(todo).toContain("EN BLANCO");
  });
  it("una columna por día hábil, desde J (noviembre 2026 = 21 → J..AD)", () => {
    const ws = armar(mk(1)).getWorksheet("RESUMEN");
    expect(ws.getCell("J11").value).toBe(2);
    expect(ws.getCell("AD11").value).toBe(30);
    expect(ws.getCell("AE11").value).toBeNull();
  });
  it("las celdas de día traen lista desplegable que rechaza códigos inválidos (el original aceptó una 'M')", () => {
    const ws = armar(mk(1)).getWorksheet("RESUMEN");
    const dv = ws.getCell("J12").dataValidation;
    expect(dv.type).toBe("list");
    expect(dv.showErrorMessage).toBe(true);
    expect(dv.formulae[0]).toContain("N,01,02");
    expect(dv.formulae[0]).not.toContain("M");
  });
  it("la leyenda y las estadísticas son FÓRMULAS (verificables a mano) y cubren todo el rango de días, incluido el último", () => {
    const wb = armar(mk(2));
    expect(wb.getWorksheet("RESUMEN").getCell("D29").value.formula).toBe('COUNTIF($J$12:$AD$25,"N")');
    const f = wb.getWorksheet("ESTADISTICAS").getCell("D8").value.formula;
    expect(f).toContain("$J12:$AD12");
  });
  it("el conteo del código 05 apunta al 05 (el original contaba el 04)", () => {
    const f = armar(mk(1)).getWorksheet("RESUMEN").getCell("D34").value.formula;
    expect(f).toContain('"05"');
  });
  it("celdas pendientes quedan amarillas con nota del motivo", () => {
    const filas = mk(1); filas[0].celdas["2026-11-02"] = { codigo: "05", codigoAuto: "05", requiereRevision: true, motivo: "Sin registro de entrada", origen: "AUTO" };
    const c = armar(filas).getWorksheet("RESUMEN").getCell("J12");
    expect(c.value).toBe("05");
    expect(c.fill.fgColor.argb).toBe("FFFFF2CC");
    expect(JSON.stringify(c.note)).toContain("Sin registro de entrada");
  });
  it("sin huella (no autorizado) lo dice; con huella la imprime en el pie", () => {
    const valorDe = (wb, etiqueta) => { let v = null; wb.getWorksheet("VERIFICACION").eachRow(r => { if (r.getCell("A").value === etiqueta) v = r.getCell("D").value; }); return v; };
    expect(valorDe(armar(mk(1), { huella: null }), "Huella SHA-256")).toContain("se calcula al autorizar");
    expect(valorDe(armar(mk(1), { huella: "ab12cd34".repeat(8) }), "Huella SHA-256")).toBe("ab12cd34".repeat(8));
    const h = "ab12cd34".repeat(8);
    expect(armar(mk(1), { huella: h }).getWorksheet("RESUMEN").getCell("A47").value).toContain("AB12-CD34");
  });
  it("se puede escribir y volver a leer (archivo válido)", async () => {
    const buf = await armar(mk(3)).xlsx.writeBuffer();
    const wb2 = new ExcelJS.Workbook(); await wb2.xlsx.load(buf);
    expect(wb2.getWorksheet("RESUMEN").getCell("C12").value).toBe("PERSONA 00");
  });
  it("anexos: 05 → oficio, 06 → soporte, 20 → reposo", () => {
    const filas = mk(1);
    filas[0].celdas["2026-11-02"].codigo = "05"; filas[0].celdas["2026-11-03"].codigo = "06"; filas[0].celdas["2026-11-04"].codigo = "20"; filas[0].celdas["2026-11-05"].codigo = "20";
    const a = anexosRequeridos(filas, dias);
    expect(a.map(x => [x.codigo, x.fechas.length]).sort()).toEqual([["05", 1], ["06", 1], ["20", 2]]);
  });
  it("helpers: letras de columna y cédulas como número", () => {
    expect([letraColumna(1), letraColumna(10), letraColumna(27), letraColumna(30)]).toEqual(["A", "J", "AA", "AD"]);
    expect(cedulaParaCelda("V-12.345.678")).toBe(12345678);
    expect(cedulaParaCelda("E-123")).toBe("E-123");
  });
});

describe("huella y payload", () => {
  it("la huella cambia si cambia UN solo código y es estable ante el orden de las filas", async () => {
    const filas = mk(3); const h1 = await huellaReporte(filas, dias);
    expect(h1).toMatch(/^[0-9a-f]{64}$/);
    expect(await huellaReporte([...filas].reverse(), dias)).toBe(h1);
    filas[1].celdas["2026-11-10"].codigo = "05";
    expect(await huellaReporte(filas, dias)).not.toBe(h1);
  });
  it("las líneas canónicas incluyen las celdas en blanco (el servidor las hashea igual)", () => {
    const filas = mk(1); filas[0].celdas["2026-11-02"].codigo = null;
    expect(lineasCanonicas(filas, dias)).toContain("V-1000|2026-11-02|");
    expect(lineasCanonicas(filas, dias)).toHaveLength(21);
  });
  it("construirPayload → hidratarReporte conserva el contenido (ida y vuelta)", () => {
    const filas = mk(2); filas[0].celdas["2026-11-09"] = { codigo: "02", codigoAuto: "02", requiereRevision: true, motivo: "m", origen: "AUTO" };
    const p = construirPayload({ sede: "cabimas", anio: 2026, mes: 11, lapso: "3-2026", filas, dias });
    expect(p.celdas).toHaveLength(2 * 21);
    expect(p.personal[0]).not.toHaveProperty("celdas");
    const h = hidratarReporte({ reporte: { anio: 2026, mes: 11, personal: p.personal }, celdas: p.celdas.map(c => ({ cedula: c.cedula, fecha: c.fecha, codigo: c.codigo, codigoAuto: c.codigo_auto, requiereRevision: c.requiere_revision, motivo: c.motivo, origen: "AUTO" })) });
    expect(h.filas[0].celdas["2026-11-09"]).toMatchObject({ codigo: "02", requiereRevision: true, motivo: "m" });
    expect(h.filas[1].celdas["2026-11-09"].codigo).toBe("N");
  });
  it("lapso del mes = el que cubre más días hábiles", () => {
    const tr = [{ lapso: "2-2026", fecha_inicio: "2026-07-01", fecha_fin: "2026-11-06" }, { lapso: "3-2026", fecha_inicio: "2026-11-09", fecha_fin: "2027-02-01" }];
    expect(lapsoDelMes(dias, tr)).toBe("3-2026");
  });
});

describe("construirMatriz + libro: el flujo de punta a punta sin base de datos", () => {
  it("un docente que falta un día aparece como excepción 05 en VERIFICACION", () => {
    const filas = construirMatriz({
      docentes: [{ id: 1, cedula: "V-1", nombre: "PEREZ, ANA" }], dias,
      horarios: [{ docente_id: 1, dia: "LUNES", hora: "7:00AM-9:00AM", lapso: "3-2026" }],
      trimestres: [{ lapso: "3-2026", fecha_inicio: "2026-10-05", fecha_fin: "2026-12-18" }],
      // Alguien más escaneó todos los lunes → hay cobertura y la falta de Ana es una inasistencia real.
      asistencias: ["02", "09", "16", "23", "30"].map(d => ({ cedula_docente: "V-77", fecha: `2026-11-${d}`, tipo: "ENTRADA", hora_registro: `2026-11-${d}T08:00:00-04:00` })),
      feriados: [], novedades: [],
    });
    const ws = armar(filas).getWorksheet("VERIFICACION");
    const textos = []; ws.eachRow(r => r.eachCell(c => textos.push(String(c.value))));
    expect(textos.some(t => t.includes("Sin registro de entrada"))).toBe(true);
    expect(textos).toContain("PENDIENTE");
  });
});

describe("matrizDesdeDatosBase + payload (lo que usan el navegador y el cron)", () => {
  const datos = {
    trimestres: [{ lapso: "3-2026", fecha_inicio: "2026-09-28", fecha_fin: "2026-12-11" }],
    horarios: [{ docente_id: 1, dia: "LUNES", hora: "09:45 - 12:00 AM", lapso: "3-2026" }, { docente_id: 2, dia: "LUNES", hora: "09:45 - 12:00 AM", lapso: "3-2026" }],
    docentes: [{ id: 1, cedula: "111", nombre: "ANA" }, { id: 2, cedula: "SIN-CI-2", sin_cedula: true, nombre: "LUIS SOLORZANO" }],
    asistencias: [{ cedula_docente: "111", nombre_docente: "Ana", fecha: "2026-11-02", tipo: "ENTRADA", hora_registro: "2026-11-02T09:40:00-04:00" }],
    feriados: [{ fecha: "2026-11-18", codigo: "09", nombre: "La Chinita" }], novedades: [],
  };
  it("devuelve filas, días y los avisos de datos", () => {
    const { filas, advertencias } = matrizDesdeDatosBase({ datos, anio: 2026, mes: 11 });
    expect(filas.map(f => f.nombre)).toEqual(["ANA", "LUIS SOLORZANO"]);
    expect(advertencias.sinCedula).toEqual([{ id: 2, nombre: "LUIS SOLORZANO" }]);
    expect(advertencias.diasSinRegistros).toHaveLength(19);     // 20 hábiles (sin el 18) − el 2
    expect(advertencias.totalDiasHabiles).toBe(20);
  });
  it("el payload lleva los avisos y las celdas en blanco de quien no tiene cédula", () => {
    const { filas, dias, advertencias } = matrizDesdeDatosBase({ datos, anio: 2026, mes: 11 });
    const p = construirPayload({ sede: "cabimas", programa: "P", anio: 2026, mes: 11, filas, dias, advertencias });
    expect(p.advertencias.sinCedula).toHaveLength(1);
    expect(p.personal.find(x => x.sinCedula)).toMatchObject({ cedula: "SIN-CI-2", docenteId: 2 });
    expect(p.celdas).toHaveLength(2 * 21);
    expect(p.celdas.filter(c => c.cedula === "SIN-CI-2").every(c => c.codigo === null && c.requiere_revision === false)).toBe(true);
  });
});

describe("VERIFICACION muestra la cédula sugerida", () => {
  it("el aviso de docentes sin cédula incluye la sugerida y cómo vincularla", () => {
    const av = { diasSinRegistros: [], totalDiasHabiles: 20, scansHuerfanos: [],
                 sinCedula: [{ id: 7, nombre: "BIANCA PIÑA", sugerida: { cedula: "17669308", registros: 3 } }, { id: 8, nombre: "ALI REYES" }] };
    const ws = armar(mk(1), { advertencias: av }).getWorksheet("VERIFICACION");
    const t = []; ws.eachRow(r => r.eachCell(c => t.push(String(c.value))));
    const todo = t.join("\n");
    expect(todo).toContain("BIANCA PIÑA → sugerida 17669308 (3 reg. QR)");
    expect(todo).toContain("ALI REYES.");               // sin sugerencia: solo el nombre
    expect(todo).toContain("confírmelas");
  });
});

describe("reporte de PERSONAL ADMINISTRATIVO en el Excel", () => {
  const adm = { ...reporte, tipo: "ADMINISTRATIVO", programa: "PNF Informática" };
  const filasAdm = () => { const f = mk(2); f[0].horario = "MATUTINO"; f[1].sinHorario = true; f[1].horario = null; f[0].cargo = "COORD. ADMINISTRATIVO"; return f; };
  const libro = (extra = {}) => construirLibro(ExcelJS, { reporte: adm, filas: filasAdm(), dias, feriados: [], resumen: resumenRevision(filasAdm()), parametros: PARAMETROS_POR_DEFECTO, ...extra });
  const textos = (wb, hoja) => { const t = []; wb.getWorksheet(hoja).eachRow(r => r.eachCell(c => t.push(String(c.value)))); return t.join("\n"); };

  it("VERIFICACION indica el tipo de reporte", () => {
    expect(textos(libro(), "VERIFICACION")).toContain("PERSONAL ADMINISTRATIVO");
    expect(textos(construirLibro(ExcelJS, { reporte, filas: mk(1), dias, feriados: [], resumen: resumenRevision(mk(1)), parametros: PARAMETROS_POR_DEFECTO }), "VERIFICACION")).toContain("PERSONAL DOCENTE");
  });
  it("RESUMEN muestra la columna HORARIO (MATUTINO) y marca «SIN HORARIO» a quien no tiene", () => {
    const ws = libro().getWorksheet("RESUMEN");
    expect(ws.getCell("E12").value).toBe("MATUTINO");
    expect(ws.getCell("G12").value).toBe("COORD. ADMINISTRATIVO");
    expect(ws.getCell("E13").value).toBe("SIN HORARIO");
  });
  it("VERIFICACION lista a los administrativos sin horario y los choques con clases (solo advertencia)", () => {
    const av = { diasSinRegistros: [], totalDiasHabiles: 20, sinCedula: [], scansHuerfanos: [],
      sinHorario: [{ id: 2, nombre: "PERSONA 01" }],
      choquesHorario: [{ nombre: "LUIS", dia: "LUNES", bloque: "MATUTINO", admin: "07:30–13:00", clase: "09:45–12:00", programa: "PNF X", solapeMin: 135 }] };
    const t = textos(libro({ advertencias: av }), "VERIFICACION");
    expect(t).toContain("Administrativos SIN HORARIO: 1");
    expect(t).toContain("PERSONA 01");
    expect(t).toContain("Choques horario administrativo / clases: 1");
    expect(t).toContain("Lunes matutino 07:30–13:00 choca con una clase 09:45–12:00");
    expect(t).toContain("solo una advertencia");
  });
  it("con muchos choques lista los primeros 15 y cuenta el resto", () => {
    const uno = { nombre: "LUIS", dia: "LUNES", bloque: "MATUTINO", admin: "07:30–13:00", clase: "09:45–12:00", programa: "", solapeMin: 135 };
    const t = textos(libro({ advertencias: { choquesHorario: Array.from({ length: 20 }, () => uno) } }), "VERIFICACION");
    expect(t).toContain("Choques horario administrativo / clases: 20");
    expect(t).toContain("…y 5 más");
  });
  it("el nombre del archivo distingue docentes de administrativos (son dos archivos)", () => {
    const base = { sede_id: "cabimas", programa: "PNF Informática", mes: 11, anio: 2026 };
    expect(nombreArchivoRRHH({ ...base, tipo: "ADMINISTRATIVO" }, "Cabimas")).toBe("ASISTENCIA_RRHH_ADMINISTRATIVOS_CABIMAS_PNF_INFORMATICA_NOVIEMBRE_2026.xlsx");
    expect(nombreArchivoRRHH({ ...base, tipo: "DOCENTE" }, "Cabimas")).toBe("ASISTENCIA_RRHH_DOCENTES_CABIMAS_PNF_INFORMATICA_NOVIEMBRE_2026.xlsx");
    expect(nombreArchivoRRHH({ ...base }, "Cabimas")).toContain("_DOCENTES_");     // reportes anteriores sin tipo
  });
  it("el libro administrativo se escribe y se vuelve a leer (archivo válido)", async () => {
    const buf = await libro().xlsx.writeBuffer();
    const wb2 = new ExcelJS.Workbook(); await wb2.xlsx.load(buf);
    expect(wb2.getWorksheet("RESUMEN").getCell("E12").value).toBe("MATUTINO");
  });
});
