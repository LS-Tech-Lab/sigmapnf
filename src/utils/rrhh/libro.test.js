// @vitest-environment node
import { describe, it, expect } from "vitest";
import ExcelJS from "exceljs";
import { diasLaborablesDelMes } from "./calendario.js";
import { construirMatriz, resumenRevision, PARAMETROS_POR_DEFECTO } from "./resolverCodigos.js";
import { construirLibro, anexosRequeridos } from "./construirLibro.js";
import { huellaReporte, lineasCanonicas } from "./huella.js";
import { construirPayload, hidratarReporte, lapsoDelMes } from "./payload.js";
import { cedulaParaCelda, letraColumna, FILAS_POR_HOJA } from "./libroRRHH.js";

const dias = diasLaborablesDelMes(2026, 11);
const mk = (n) => Array.from({ length: n }, (_, i) => ({
  cedula: `V-${1000 + i}`, nombre: `PERSONA ${String(i).padStart(2, "0")}`, cargo: "DOCENTE", condicion: "ORDINARIO", horario: "MATUTINO",
  celdas: Object.fromEntries(dias.map(d => [d.fecha, { codigo: "N", codigoAuto: "N", requiereRevision: false, motivo: null, origen: "AUTO" }])),
}));
const reporte = { sede: "cabimas", sedeNombre: "Cabimas", programa: "PNF Informática", anio: 2026, mes: 11, lapso: "3-2026", estado: "EN_REVISION", generadoEn: "2026-12-01 06:00" };
const armar = (filas, extra = {}) => construirLibro(ExcelJS, { reporte, filas, dias, feriados: [], resumen: resumenRevision(filas), parametros: PARAMETROS_POR_DEFECTO, ...extra });

describe("libro Excel", () => {
  it("14 personas → 1 hoja RESUMEN; 15 → 2 (paginación como el formato de tamaño fijo)", () => {
    expect(armar(mk(14)).worksheets.map(w => w.name)).toEqual(["INSTRUCTIVO DE LLENADO", "RESUMEN", "ESTADISTICAS", "VERIFICACION"]);
    expect(armar(mk(15)).worksheets.map(w => w.name)).toContain("RESUMEN (2)");
    expect(FILAS_POR_HOJA).toBe(14);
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
    expect(armar(mk(1), { huella: null }).getWorksheet("VERIFICACION").getCell("D8").value).toContain("se calcula al autorizar");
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
      trimestres: [{ lapso: "3-2026", fecha_inicio: "2026-10-05", fecha_fin: "2026-12-18" }], asistencias: [], feriados: [], novedades: [],
    });
    const ws = armar(filas).getWorksheet("VERIFICACION");
    const textos = []; ws.eachRow(r => r.eachCell(c => textos.push(String(c.value))));
    expect(textos.some(t => t.includes("Sin registro de entrada"))).toBe(true);
    expect(textos).toContain("PENDIENTE");
  });
});
