import { describe, it, expect } from "vitest";
import { diasLaborablesDelMes, nombreDia, rangoDelMes, mesAnterior } from "./calendario.js";
import { claveCedula, esSinCedula } from "./cedula.js";
import { normalizarCodigo, esCodigoValido, CODIGOS } from "./codigos.js";
import {
  resolverCodigoDia, construirMatriz, resumenRevision, calcularAdvertencias, minutosVE, parseBloque, PARAMETROS_POR_DEFECTO,
} from "./resolverCodigos.js";
import { calcularEstadisticas } from "./estadisticas.js";

const ts = (fecha, hhmm) => `${fecha}T${hhmm}:00-04:00`; // hora Venezuela

describe("calendario", () => {
  it("noviembre 2026 tiene 21 días hábiles: del lunes 2 al lunes 30 (igual que el formato adjunto)", () => {
    const d = diasLaborablesDelMes(2026, 11);
    expect(d).toHaveLength(21);
    expect(d[0]).toMatchObject({ fecha: "2026-11-02", letra: "L" });
    expect(d[20]).toMatchObject({ fecha: "2026-11-30", letra: "L" });
    expect(d.map(x => x.letra).slice(0, 5)).toEqual(["L", "M", "M", "J", "V"]);
  });
  it("rechaza mes inválido", () => expect(() => diasLaborablesDelMes(2026, 13)).toThrow(RangeError));
  it("nombreDia usa el formato de horarios.dia", () => expect(nombreDia(3)).toBe("MIÉRCOLES"));
  it("rango y mes anterior", () => {
    expect(rangoDelMes(2026, 2)).toEqual({ desde: "2026-02-01", hasta: "2026-02-28" });
    expect(mesAnterior("2027-01-01")).toEqual({ anio: 2026, mes: 12 });
  });
});

describe("códigos", () => {
  it("catálogo: N + 01..22, sin duplicados", () => {
    expect(CODIGOS).toHaveLength(23);
    expect(new Set(CODIGOS.map(c => c.codigo)).size).toBe(23);
  });
  it("normaliza como llega de Excel", () => {
    expect(normalizarCodigo(5)).toBe("05");
    expect(normalizarCodigo(" n ")).toBe("N");
    expect(normalizarCodigo("")).toBeNull();
  });
  it("'M' (typo del archivo original, celda L12) no es un código válido", () => {
    expect(esCodigoValido("M")).toBe(false);
  });
});

describe("minutosVE / parseBloque", () => {
  it("convierte UTC a hora de Venezuela", () => {
    expect(minutosVE("2026-11-03T11:30:00Z")).toBe(7 * 60 + 30);
    expect(minutosVE("2026-11-03T03:30:00Z")).toBe(23 * 60 + 30); // día anterior en VE
    expect(minutosVE(null)).toBeNull();
  });
  it("lee bloques con el formato irregular de horarios.hora", () => {
    expect(parseBloque("7:00AM-8:30AM")).toEqual({ ini: 420, fin: 510 });
    expect(parseBloque("3:15-5:30PM")).toEqual({ ini: 15 * 60 + 15, fin: 17 * 60 + 30 });
    expect(parseBloque("basura")).toBeNull();
  });
});

describe("resolverCodigoDia", () => {
  const clase = [{ ini: 7 * 60, fin: 9 * 60 }, { ini: 9 * 60 + 15, fin: 11 * 60 }];
  const m = (h, mi) => h * 60 + mi;

  it("entrada y salida a tiempo → N sin revisión", () => {
    expect(resolverCodigoDia({ bloques: clase, entradaMin: m(6, 55), salidaMin: m(11, 0) }))
      .toEqual({ codigo: "N", requiereRevision: false, motivo: null });
  });
  it("dentro de la tolerancia (10 min) no es tardanza", () => {
    expect(resolverCodigoDia({ bloques: clase, entradaMin: m(7, 10), salidaMin: m(11, 0) }).codigo).toBe("N");
    expect(resolverCodigoDia({ bloques: clase, entradaMin: m(7, 11), salidaMin: m(11, 0) }).codigo).toBe("02");
  });
  it("tarde → 02 y va a revisión con el motivo en minutos", () => {
    const r = resolverCodigoDia({ bloques: clase, entradaMin: m(7, 42), salidaMin: m(11, 0) });
    expect(r.codigo).toBe("02");
    expect(r.requiereRevision).toBe(true);
    expect(r.motivo).toContain("+42 min");
  });
  it("tarde con novedad 01 → 01 y ya no es adverso", () => {
    const r = resolverCodigoDia({ bloques: clase, entradaMin: m(7, 42), salidaMin: m(11, 0), novedad: { codigo: "01" } });
    expect(r).toMatchObject({ codigo: "01", requiereRevision: false });
  });
  it("salida anticipada → 04; con novedad 03 → 03", () => {
    expect(resolverCodigoDia({ bloques: clase, entradaMin: m(7, 0), salidaMin: m(9, 30) }))
      .toMatchObject({ codigo: "04", requiereRevision: true });
    expect(resolverCodigoDia({ bloques: clase, entradaMin: m(7, 0), salidaMin: m(9, 30), novedad: { codigo: "03" } }))
      .toMatchObject({ codigo: "03", requiereRevision: false });
  });
  it("tarde Y salida anticipada: gana la tardanza pero se avisa que es doble", () => {
    const r = resolverCodigoDia({ bloques: clase, entradaMin: m(8, 0), salidaMin: m(9, 30) });
    expect(r.codigo).toBe("02");
    expect(r.motivo).toContain("un solo código");
  });
  it("sin salida: N provisional pero se marca (exigirSalida)", () => {
    const r = resolverCodigoDia({ bloques: clase, entradaMin: m(7, 0), salidaMin: null });
    expect(r).toMatchObject({ codigo: "N", requiereRevision: true });
    const sin = resolverCodigoDia({ bloques: clase, entradaMin: m(7, 0), salidaMin: null, params: { exigirSalida: false } });
    expect(sin.requiereRevision).toBe(false);
  });
  it("clases programadas y ningún registro → 05 a revisar", () => {
    const r = resolverCodigoDia({ bloques: clase });
    expect(r).toMatchObject({ codigo: "05", requiereRevision: true });
    expect(r.motivo).toContain("07:00–11:00");
  });
  it("entrada registrada después de terminar las clases → 05", () => {
    expect(resolverCodigoDia({ bloques: clase, entradaMin: m(12, 0), salidaMin: m(12, 30) }).codigo).toBe("05");
  });
  it("día SIN COBERTURA (nadie escaneó en la sede): no se infiere inasistencia, queda en blanco", () => {
    expect(resolverCodigoDia({ bloques: clase, sinCobertura: true }))
      .toEqual({ codigo: null, requiereRevision: false, motivo: null });
  });
  it("con cobertura, la misma ausencia sí es 05", () => {
    expect(resolverCodigoDia({ bloques: clase, sinCobertura: false }).codigo).toBe("05");
  });
  it("sin cobertura un feriado o una novedad siguen mandando", () => {
    expect(resolverCodigoDia({ bloques: clase, sinCobertura: true, feriado: { codigo: "09", nombre: "X" } }).codigo).toBe("09");
    expect(resolverCodigoDia({ bloques: clase, sinCobertura: true, novedad: { codigo: "20" } }).codigo).toBe("20");
  });
  it("sin clases y sin registro → celda en blanco (no se inventa una N)", () => {
    expect(resolverCodigoDia({})).toEqual({ codigo: null, requiereRevision: false, motivo: null });
  });
  it("escaneo en día sin clases → N", () => {
    expect(resolverCodigoDia({ entradaMin: m(8, 0), salidaMin: m(10, 0) })).toMatchObject({ codigo: "N", requiereRevision: false });
  });
  it("feriado manda sobre inasistencia y no necesita revisión", () => {
    expect(resolverCodigoDia({ feriado: { codigo: "09", nombre: "La Chinita" }, bloques: clase }))
      .toEqual({ codigo: "09", requiereRevision: false, motivo: null });
  });
  it("asistir en feriado se marca por si es trabajo extra", () => {
    expect(resolverCodigoDia({ feriado: { codigo: "09", nombre: "X" }, bloques: clase, entradaMin: m(7, 0) }).requiereRevision).toBe(true);
  });
  it("novedad de reposo médico reemplaza la inasistencia", () => {
    expect(resolverCodigoDia({ bloques: clase, novedad: { codigo: "20" } }))
      .toEqual({ codigo: "20", requiereRevision: false, motivo: null });
  });
  it("reposo + escaneo el mismo día es contradictorio → revisión", () => {
    expect(resolverCodigoDia({ bloques: clase, entradaMin: m(7, 0), novedad: { codigo: "20" } }))
      .toMatchObject({ codigo: "20", requiereRevision: true });
  });
  it("los parámetros por defecto no se pueden mutar", () => {
    expect(Object.isFrozen(PARAMETROS_POR_DEFECTO)).toBe(true);
  });
});

describe("construirMatriz (mes completo)", () => {
  const dias = diasLaborablesDelMes(2026, 11);
  const trimestres = [{ lapso: "3-2026", fecha_inicio: "2026-10-05", fecha_fin: "2026-12-18" }];
  const docentes = [
    { id: 1, cedula: "V-1", nombre: "PEREZ, ANA" },
    { id: 2, cedula: "V-2", nombre: "ABREU, LUIS" },
    { id: 3, cedula: "V-3", nombre: "SIN CLASES, NADIE" },
  ];
  // Ana: lunes y miércoles 7:00–9:00. Luis: lunes 7:00–9:00.
  const horarios = [
    { docente_id: 1, dia: "LUNES", hora: "7:00AM-9:00AM", lapso: "3-2026" },
    { docente_id: 1, dia: "MIÉRCOLES", hora: "7:00AM-9:00AM", lapso: "3-2026" },
    { docente_id: 2, dia: "LUNES", hora: "7:00AM-9:00AM", lapso: "3-2026" },
  ];
  const reg = (ced, fecha, tipo, hhmm) => ({ cedula_docente: ced, fecha, tipo, hora_registro: ts(fecha, hhmm) });
  // Ana viene todos sus días a tiempo salvo el 9 (no viene) y el 16 (llega 8:00).
  const asistencias = [];
  for (const f of ["2026-11-02", "2026-11-04", "2026-11-11", "2026-11-23", "2026-11-25", "2026-11-30"]) {
    asistencias.push(reg("V-1", f, "ENTRADA", "06:58"), reg("V-1", f, "SALIDA", "09:00"));
  }
  asistencias.push(reg("V-1", "2026-11-16", "ENTRADA", "08:00"), reg("V-1", "2026-11-16", "SALIDA", "09:00"));
  asistencias.push(reg("V-1", "2026-11-18", "ENTRADA", "07:00")); // miércoles 18 = feriado
  // El 9 nadie de esta lista escaneó, pero alguien más sí (cédula desconocida): hubo cobertura,
  // así que la falta de Ana ese día SÍ es una inasistencia a revisar.
  asistencias.push(reg("V-99", "2026-11-09", "ENTRADA", "08:00"));
  const feriados = [{ fecha: "2026-11-18", codigo: "09", nombre: "Día de La Chinita" }];
  const novedades = [{ cedula: "V-2", fecha_desde: "2026-11-02", fecha_hasta: "2026-11-30", codigo: "20" }];

  const filas = construirMatriz({ docentes, dias, horarios, trimestres, asistencias, feriados, novedades });

  it("excluye a quien no tiene clases, registros ni novedades", () => {
    expect(filas.map(f => f.cedula)).toEqual(["V-2", "V-1"]); // ordenado por nombre: ABREU, PEREZ
  });
  it("Ana: N en lo normal, 05 el 9, 02 el 16, 09 el 18 (asistió → revisar)", () => {
    const a = filas.find(f => f.cedula === "V-1").celdas;
    expect(a["2026-11-02"].codigo).toBe("N");
    expect(a["2026-11-09"]).toMatchObject({ codigo: "05", requiereRevision: true });
    expect(a["2026-11-16"]).toMatchObject({ codigo: "02", requiereRevision: true });
    expect(a["2026-11-18"]).toMatchObject({ codigo: "09", requiereRevision: true });
    expect(a["2026-11-03"].codigo).toBeNull(); // martes: no tiene clases
  });
  it("Luis: reposo médico todo el mes → 20 en TODOS los días hábiles, sin revisión", () => {
    const l = filas.find(f => f.cedula === "V-2").celdas;
    // los feriados del catálogo mandan sobre la novedad: el 18 es 09
    expect(l["2026-11-18"].codigo).toBe("09");
    expect(l["2026-11-10"]).toMatchObject({ codigo: "20", requiereRevision: false });
  });
  it("el resumen separa lo automático de lo pendiente", () => {
    // Ana: 9 celdas con código (5 lunes + 4 miércoles); 3 a revisar (9→05, 16→02, 18→09 con asistencia).
    // Luis: 21 celdas (reposo todo el mes; el 18 es feriado), ninguna a revisar.
    const r = resumenRevision(filas);
    expect(r).toMatchObject({ total: 30, pendientes: 3, auto: 27, revisadas: 0, vacias: 12, pctAuto: 90 });
  });
});

describe("estadísticas", () => {
  const dias = diasLaborablesDelMes(2026, 11);
  const celdas = (m) => Object.fromEntries(dias.map(d => [d.fecha, { codigo: m[d.fecha] ?? "N" }]));
  const filas = [
    { cedula: "V-1", nombre: "A", celdas: celdas({ "2026-11-09": "05", "2026-11-18": "09" }) },
    { cedula: "V-2", nombre: "B", celdas: celdas({ "2026-11-02": "20", "2026-11-18": "09", "2026-11-30": "05" }) },
  ];
  const e = calcularEstadisticas(filas, dias, { diasNoLaborables: 1, horasJornada: 7 });

  it("cuenta el 05 como injustificada (el original contaba el 04) e INCLUYE el 30 (el original lo dejaba fuera)", () => {
    expect(e.total["05"]).toBe(2);
    expect(e.resumen.ausenciasInjustificadas).toBe(2);
  });
  it("horas laborables = (21 − 1 feriado) × 7 × 2 personas", () => {
    expect(e.resumen.diasLaborables).toBe(20);
    expect(e.resumen.horasLaborables).toBe(20 * 7 * 2);
  });
  it("justificadas = 09×2 + 20×1 = 3; ausentismo = horas / horas laborables", () => {
    expect(e.resumen.ausenciasJustificadas).toBe(3);
    expect(e.resumen.ausentismoInvoluntario).toBeCloseTo((3 * 7) / 280, 10);
    expect(e.resumen.ausentismoVoluntario).toBeCloseTo((2 * 7) / 280, 10);
    expect(e.resumen.repososMedicos).toBe(1);
  });
  it("asistencias normales = el resto de celdas (42 − 5 no-presencia)", () => {
    expect(e.resumen.asistenciasNormales).toBe(42 - 5);
  });
});

describe("cédulas", () => {
  it("claveCedula iguala los formatos habituales", () => {
    for (const v of ["V-12.345.678", "v12345678", " 12345678 ", 12345678]) expect(claveCedula(v)).toBe("12345678");
    expect(claveCedula("E-81234567")).toBe("E81234567");
    expect(claveCedula(null)).toBe("");
  });
  it("esSinCedula reconoce la clave sustituta del servidor", () => {
    expect(esSinCedula("SIN-CI-203")).toBe(true);
    expect(esSinCedula("12345678")).toBe(false);
  });
});

describe("construirMatriz: casos de la auditoría con datos reales", () => {
  const dias2 = diasLaborablesDelMes(2026, 11);
  const trim = [{ lapso: "3-2026", fecha_inicio: "2026-09-28", fecha_fin: "2026-12-11" }];
  const hor = (id, dia = "LUNES") => ({ docente_id: id, dia, hora: "09:45 - 12:00 AM", lapso: "3-2026" });
  const scan = (ced, fecha, tipo, hh) => ({ cedula_docente: ced, fecha, tipo, hora_registro: `${fecha}T${hh}:00-04:00` });

  it("un mes SIN NINGÚN registro QR no produce ni una sola inasistencia (antes: 748 falsos «05»)", () => {
    const filas = construirMatriz({ docentes: [{ id: 1, cedula: "111", nombre: "A" }, { id: 2, cedula: "222", nombre: "B" }],
      dias: dias2, horarios: [hor(1), hor(2, "MARTES")], trimestres: trim, asistencias: [], feriados: [], novedades: [] });
    expect(filas).toHaveLength(2);
    const cods = filas.flatMap(f => Object.values(f.celdas).map(c => c.codigo));
    expect(cods.every(c => c === null)).toBe(true);
    expect(resumenRevision(filas).pendientes).toBe(0);
  });
  it("docente SIN cédula: aparece en el reporte (no se omite) con la fila en blanco", () => {
    const filas = construirMatriz({ docentes: [{ id: 203, cedula: "SIN-CI-203", sin_cedula: true, nombre: "LUIS SOLORZANO" }],
      dias: dias2, horarios: [hor(203)], trimestres: trim, asistencias: [scan("999", "2026-11-02", "ENTRADA", "08:00")], feriados: [], novedades: [] });
    expect(filas).toHaveLength(1);
    expect(filas[0]).toMatchObject({ nombre: "LUIS SOLORZANO", sinCedula: true, docenteId: 203 });
    expect(Object.values(filas[0].celdas).every(c => c.codigo === null && !c.requiereRevision)).toBe(true);
  });
  it("el escaneo con formato distinto («V-111») sí encuentra al docente («111»)", () => {
    const filas = construirMatriz({ docentes: [{ id: 1, cedula: "111", nombre: "A" }], dias: dias2, horarios: [hor(1)], trimestres: trim,
      asistencias: [scan("V-111", "2026-11-02", "ENTRADA", "09:40"), scan("V-111", "2026-11-02", "SALIDA", "12:00")], feriados: [], novedades: [] });
    expect(filas[0].celdas["2026-11-02"]).toMatchObject({ codigo: "N", requiereRevision: false });
  });
  it("con cobertura parcial: quien no escaneó SÍ es 05, quien escaneó es N", () => {
    const filas = construirMatriz({ docentes: [{ id: 1, cedula: "111", nombre: "A" }, { id: 2, cedula: "222", nombre: "B" }],
      dias: dias2, horarios: [hor(1), hor(2)], trimestres: trim,
      asistencias: [scan("111", "2026-11-02", "ENTRADA", "09:40"), scan("111", "2026-11-02", "SALIDA", "12:00")], feriados: [], novedades: [] });
    const por = Object.fromEntries(filas.map(f => [f.nombre, f.celdas["2026-11-02"]]));
    expect(por.A.codigo).toBe("N");
    expect(por.B).toMatchObject({ codigo: "05", requiereRevision: true });
    expect(filas[0].celdas["2026-11-09"].codigo).toBeNull(); // el 9 nadie escaneó → sin cobertura
  });
});

describe("calcularAdvertencias", () => {
  const dias3 = diasLaborablesDelMes(2026, 11);
  it("días sin registros (excluye feriados), docentes sin cédula y escaneos huérfanos", () => {
    const filas = [{ cedula: "SIN-CI-1", nombre: "X", sinCedula: true, docenteId: 1, celdas: {} }];
    const a = calcularAdvertencias({
      filas, dias: dias3,
      docentes: [{ cedula: "111" }],
      asistencias: [{ cedula_docente: "111", nombre_docente: "OK", fecha: "2026-11-02", tipo: "ENTRADA" },
                    { cedula_docente: "999", nombre_docente: "TECLEO", fecha: "2026-11-03", tipo: "ENTRADA" },
                    { cedula_docente: "999", nombre_docente: "TECLEO", fecha: "2026-11-04", tipo: "SALIDA" }],
      feriados: [{ fecha: "2026-11-18" }],
    });
    expect(a.totalDiasHabiles).toBe(20);               // 21 − el feriado
    expect(a.diasSinRegistros).toHaveLength(18);       // solo el 2 y el 3 tuvieron entradas
    expect(a.diasSinRegistros).not.toContain("2026-11-18");
    expect(a.sinCedula).toEqual([{ id: 1, nombre: "X" }]);
    expect(a.scansHuerfanos).toEqual([{ cedula: "999", nombre: "TECLEO", dias: ["2026-11-03", "2026-11-04"] }]);
  });
  it("sin avisos cuando todo está en orden", () => {
    const d = [{ fecha: "2026-11-02" }, { fecha: "2026-11-03" }];
    const a = calcularAdvertencias({ filas: [], dias: d, docentes: [{ cedula: "1" }],
      asistencias: d.map(x => ({ cedula_docente: "1", fecha: x.fecha, tipo: "ENTRADA" })), feriados: [] });
    expect(a).toMatchObject({ diasSinRegistros: [], sinCedula: [], scansHuerfanos: [] });
  });
});

describe("calcularAdvertencias: sugerencia de cédula", () => {
  const dias4 = [{ fecha: "2026-11-02" }];
  const filas4 = [{ cedula: "SIN-CI-7", nombre: "BIANCA PIÑA", sinCedula: true, docenteId: 7, celdas: {} },
                  { cedula: "SIN-CI-8", nombre: "ALI REYES", sinCedula: true, docenteId: 8, celdas: {} }];
  it("agrega la cédula sugerida solo a quien el servidor la propuso", () => {
    const a = calcularAdvertencias({ filas: filas4, dias: dias4, sugerencias: [{ docente_id: 7, cedula: "17669308", registros: 3 }] });
    expect(a.sinCedula).toEqual([
      { id: 7, nombre: "BIANCA PIÑA", sugerida: { cedula: "17669308", registros: 3 } },
      { id: 8, nombre: "ALI REYES" },
    ]);
  });
  it("sin sugerencias el formato anterior no cambia", () => {
    expect(calcularAdvertencias({ filas: filas4, dias: dias4 }).sinCedula).toEqual([{ id: 7, nombre: "BIANCA PIÑA" }, { id: 8, nombre: "ALI REYES" }]);
  });
});
