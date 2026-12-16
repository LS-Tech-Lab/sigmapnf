import { describe, it, expect } from "vitest";
import { diasLaborablesDelMes } from "./calendario.js";
import { construirMatriz, resumenRevision, calcularAdvertencias } from "./resolverCodigos.js";
import {
  BLOQUES_ADMIN, lapsoAdminDeFecha, lapsoEfectivoAdmin, horaAMin, hora12, rango12, etiquetaHorarioAdmin, construirMatrizAdmin, detectarChoques, textoChoque, etiquetaTipo,
} from "./admin.js";
import { matrizDesdeDatosBase, construirPayload } from "./payload.js";

const dias = diasLaborablesDelMes(2026, 11);
const trim = [{ lapso: "3-2026", fecha_inicio: "2026-09-28", fecha_fin: "2026-12-11" }];
const scan = (ced, fecha, tipo, hh) => ({ cedula_docente: ced, nombre_docente: "X", fecha, tipo, hora_registro: `${fecha}T${hh}:00-04:00` });
const bq = (personal_id, dia, bloque, extra = {}) => ({ personal_id, lapso: "3-2026", dia, bloque,
  hora_inicio: BLOQUES_ADMIN[bloque].inicio, hora_fin: BLOQUES_ADMIN[bloque].fin, ...extra });
const LMV = ["LUNES", "MARTES", "MIÉRCOLES", "JUEVES", "VIERNES"];

describe("bloques administrativos", () => {
  it("son los acordados: matutino 07:30–13:00 y vespertino 13:00–17:30", () => {
    expect(BLOQUES_ADMIN.MATUTINO).toMatchObject({ inicio: "07:30", fin: "13:00" });
    expect(BLOQUES_ADMIN.VESPERTINO).toMatchObject({ inicio: "13:00", fin: "17:30" });
    expect(Object.isFrozen(BLOQUES_ADMIN.MATUTINO)).toBe(true);
  });
  it("horaAMin acepta HH:MM y HH:MM:SS", () => {
    expect(horaAMin("07:30")).toBe(450);
    expect(horaAMin("17:30:00")).toBe(1050);
    expect(horaAMin("basura")).toBeNull();
  });
  it("etiqueta de la columna HORARIO del formato", () => {
    expect(etiquetaHorarioAdmin([{ bloque: "MATUTINO" }, { bloque: "MATUTINO" }])).toBe("MATUTINO");
    expect(etiquetaHorarioAdmin([{ bloque: "VESPERTINO" }])).toBe("VESPERTINO");
    expect(etiquetaHorarioAdmin([{ bloque: "MATUTINO" }, { bloque: "VESPERTINO" }])).toBe("MATUTINO Y VESPERTINO");
    expect(etiquetaHorarioAdmin([])).toBe("");
  });
  it("etiquetaTipo", () => { expect(etiquetaTipo("ADMINISTRATIVO")).toBe("Administrativos"); expect(etiquetaTipo("DOCENTE")).toBe("Docentes"); });
});

describe("construirMatrizAdmin", () => {
  const p1 = { id: 1, cedula: "111", nombre: "ANA ADMIN", cargo: "ASISTENTE ADMINISTRATIVO", condicion: "ORDINARIO" };
  const p2 = { id: 2, cedula: "222", nombre: "BETO SIN HORARIO" };
  const base = (extra) => construirMatrizAdmin({ personal: [p1, p2], dias, trimestres: trim, feriados: [], novedades: [], asistencias: [], bloques: LMV.map(d => bq(1, d, "MATUTINO")), ...extra });
  const dia = (f, fecha) => f.find(x => x.nombre === "ANA ADMIN").celdas[fecha];

  it("entrada y salida dentro del bloque → N sin revisión", () => {
    const f = base({ asistencias: [scan("111", "2026-11-02", "ENTRADA", "07:25"), scan("111", "2026-11-02", "SALIDA", "13:05")] });
    expect(dia(f, "2026-11-02")).toMatchObject({ codigo: "N", requiereRevision: false });
  });
  it("llega después de 07:40 (07:30 + 10 min) → 02; sale antes de 12:50 → 04", () => {
    const f = base({ asistencias: [
      scan("111", "2026-11-03", "ENTRADA", "07:50"), scan("111", "2026-11-03", "SALIDA", "13:00"),
      scan("111", "2026-11-04", "ENTRADA", "07:30"), scan("111", "2026-11-04", "SALIDA", "12:00")] });
    expect(dia(f, "2026-11-03")).toMatchObject({ codigo: "02", requiereRevision: true });
    expect(dia(f, "2026-11-04")).toMatchObject({ codigo: "04", requiereRevision: true });
  });
  it("sin entrada con cobertura (otra persona sí escaneó) → 05; sin cobertura → en blanco", () => {
    const f = base({ asistencias: [scan("999", "2026-11-05", "ENTRADA", "07:30")] });
    expect(dia(f, "2026-11-05")).toMatchObject({ codigo: "05", requiereRevision: true });
    expect(dia(f, "2026-11-06").codigo).toBeNull();
  });
  it("feriado y novedad siguen mandando", () => {
    const f = base({ feriados: [{ fecha: "2026-11-18", codigo: "09", nombre: "La Chinita" }],
      novedades: [{ cedula: "V-111", fecha_desde: "2026-11-09", fecha_hasta: "2026-11-10", codigo: "20" }],
      asistencias: [scan("999", "2026-11-09", "ENTRADA", "08:00")] });
    expect(dia(f, "2026-11-18").codigo).toBe("09");
    expect(dia(f, "2026-11-09")).toMatchObject({ codigo: "20", requiereRevision: false });
  });
  it("un día SIN bloque administrativo no recibe «N» aunque haya escaneado (puede haber venido por sus clases)", () => {
    const soloLunes = [bq(1, "LUNES", "MATUTINO")];
    const f = base({ bloques: soloLunes, asistencias: [scan("111", "2026-11-05", "ENTRADA", "08:00"), scan("111", "2026-11-05", "SALIDA", "10:00")] });
    expect(dia(f, "2026-11-05").codigo).toBeNull();                // jueves: sin bloque
    expect(dia(f, "2026-11-02").codigo).toBeNull();                // lunes sin cobertura
  });
  it("persona sin ningún bloque en el mes: fila en blanco marcada sinHorario (no se inventa horario)", () => {
    const f = base({ asistencias: [scan("999", "2026-11-02", "ENTRADA", "08:00")] });
    const beto = f.find(x => x.nombre === "BETO SIN HORARIO");
    expect(beto.sinHorario).toBe(true);
    expect(Object.values(beto.celdas).every(c => c.codigo === null)).toBe(true);
    expect(f.find(x => x.nombre === "ANA ADMIN").sinHorario).toBe(false);
  });
  it("columnas del formato: cargo, condición y HORARIO", () => {
    const ana = base().find(x => x.nombre === "ANA ADMIN");
    expect(ana).toMatchObject({ cargo: "ASISTENTE ADMINISTRATIVO", condicion: "ORDINARIO", horario: "MATUTINO", sinCedula: false, personalId: 1 });
  });
  it("un bloque con horas ilegibles se ignora en vez de inventar un horario", () => {
    const f = base({ bloques: [bq(1, "LUNES", "MATUTINO", { hora_inicio: "xx", hora_fin: "13:00" })] });
    expect(f.find(x => x.nombre === "ANA ADMIN").sinHorario).toBe(true);
  });
  it("resumenRevision funciona igual con filas administrativas", () => {
    const f = base({ asistencias: [scan("999", "2026-11-05", "ENTRADA", "07:30")] });
    // El jueves 5 alguien SÍ escaneó (hay cobertura) y Ana tenía bloque → un solo 05 pendiente.
    // Beto no tiene horario: sus celdas están en blanco y no suman pendientes.
    expect(resumenRevision(f).pendientes).toBe(1);
  });
});

describe("DOBLE ROL: el mismo par entrada/salida evaluado por cada archivo contra SUS bloques", () => {
  // Luis: administrativo lunes 07:30–13:00 y docente lunes 14:00–16:00 (no chocan).
  const adm = { id: 1, cedula: "18341588", nombre: "LUIS SOLORZANO", cargo: "COORD. ADMINISTRATIVO", condicion: "ORDINARIO" };
  const doc = { id: 203, cedula: "18341588", nombre: "LUIS SOLORZANO" };
  const clase = [{ docente_id: 203, dia: "LUNES", hora: "02:00 - 04:00 PM", lapso: "3-2026" }];
  const matrices = (asistencias) => ({
    a: construirMatrizAdmin({ personal: [adm], dias, bloques: [bq(1, "LUNES", "MATUTINO")], trimestres: trim, asistencias })[0].celdas,
    d: construirMatriz({ docentes: [doc], dias, horarios: clase, trimestres: trim, asistencias })[0].celdas,
  });

  it("llega 07:25 y sale 16:05: N en el archivo administrativo Y N en el de docentes", () => {
    const { a, d } = matrices([scan("V-18341588", "2026-11-02", "ENTRADA", "07:25"), scan("V-18341588", "2026-11-02", "SALIDA", "16:05")]);
    expect(a["2026-11-02"]).toMatchObject({ codigo: "N", requiereRevision: false });
    expect(d["2026-11-02"]).toMatchObject({ codigo: "N", requiereRevision: false });
  });
  it("la tardanza se mide contra el primer bloque de CADA archivo: llega 13:55 solo a clase → docente N", () => {
    const { d } = matrices([scan("18341588", "2026-11-09", "ENTRADA", "13:55"), scan("18341588", "2026-11-09", "SALIDA", "16:00")]);
    expect(d["2026-11-09"].codigo).toBe("N");
  });
  it("limitación conocida: si marca SALIDA al mediodía (única que admite la base) el archivo docente la ve como salida anticipada y la manda a revisión", () => {
    const { a, d } = matrices([scan("18341588", "2026-11-16", "ENTRADA", "07:30"), scan("18341588", "2026-11-16", "SALIDA", "13:00")]);
    expect(a["2026-11-16"].codigo).toBe("N");
    expect(d["2026-11-16"]).toMatchObject({ codigo: "04", requiereRevision: true });
  });
});

describe("detectarChoques", () => {
  const admin = [
    { cedula: "111", nombre: "ANA", lapso: "3-2026", dia: "LUNES", bloque: "MATUTINO", hora_inicio: "07:30", hora_fin: "13:00" },
    { cedula: "111", nombre: "ANA", lapso: "3-2026", dia: "MARTES", bloque: "VESPERTINO", hora_inicio: "13:00", hora_fin: "17:30" },
  ];
  it("solapamiento → choque con los minutos de solape", () => {
    const c = detectarChoques({ admin, clases: [{ cedula: "V-111", nombre: "ANA", lapso: "3-2026", dia: "LUNES", hora: "09:45 - 12:00 AM", programa: "PNF X" }] });
    expect(c).toHaveLength(1);
    expect(c[0]).toMatchObject({ dia: "LUNES", bloque: "MATUTINO", admin: "07:30–13:00", clase: "09:45–12:00", solapeMin: 135, programa: "PNF X" });
    expect(textoChoque(c[0])).toContain("Lunes matutino 07:30–13:00 choca con una clase 09:45–12:00");
  });
  it("tocarse en el borde NO es choque (clase 13:00 tras el bloque matutino que termina 13:00)", () => {
    expect(detectarChoques({ admin, clases: [{ cedula: "111", nombre: "ANA", lapso: "3-2026", dia: "LUNES", hora: "01:00 - 03:15 PM" }] })).toEqual([]);
  });
  it("otro día u otro lapso no chocan; varias clases solapadas dan varios choques", () => {
    const clases = [
      { cedula: "111", nombre: "ANA", lapso: "3-2026", dia: "MIÉRCOLES", hora: "09:00 - 10:30 AM" },
      { cedula: "111", nombre: "ANA", lapso: "2-2026", dia: "LUNES", hora: "09:00 - 10:30 AM" },
      { cedula: "111", nombre: "ANA", lapso: "3-2026", dia: "MARTES", hora: "03:15 - 05:30 PM" },
      { cedula: "111", nombre: "ANA", lapso: "3-2026", dia: "MARTES", hora: "01:30 - 03:00 PM" },
    ];
    const c = detectarChoques({ admin, clases });
    expect(c.map(x => x.clase)).toEqual(["13:30–15:00", "15:15–17:30"]);
  });
  it("tolera cruce vacío o con horas ilegibles", () => {
    expect(detectarChoques(null)).toEqual([]);
    expect(detectarChoques({ admin, clases: [{ cedula: "111", lapso: "3-2026", dia: "LUNES", hora: "???" }] })).toEqual([]);
  });
});

describe("matrizDesdeDatosBase con tipo ADMINISTRATIVO", () => {
  const datos = {
    tipo: "ADMINISTRATIVO", trimestres: trim,
    personal: [{ id: 1, cedula: "18341588", nombre: "LUIS", cargo: "COORD", condicion: null, programa: "" }, { id: 2, cedula: "222", nombre: "SIN HORARIO", programa: "" }],
    bloques_admin: [{ personal_id: 1, lapso: "3-2026", dia: "LUNES", bloque: "MATUTINO", hora_inicio: "07:30", hora_fin: "13:00" }],
    asistencias: [{ cedula_docente: "555", nombre_docente: "DOCENTE ESCANEO", fecha: "2026-11-02", tipo: "ENTRADA", hora_registro: "2026-11-02T08:00:00-04:00" }],
    feriados: [], novedades: [],
    cedulas_conocidas: ["18341588", "222", "555"],
    cruce: { admin: [{ cedula: "18341588", nombre: "LUIS", lapso: "3-2026", dia: "LUNES", bloque: "MATUTINO", hora_inicio: "07:30", hora_fin: "13:00" }],
             clases: [{ cedula: "18341588", nombre: "LUIS", lapso: "3-2026", dia: "LUNES", hora: "09:45 - 12:00 AM" },
                      { cedula: "777", nombre: "OTRO", lapso: "3-2026", dia: "LUNES", hora: "09:45 - 12:00 AM" }] },
  };
  it("elige el constructor administrativo y arma los avisos propios del tipo", () => {
    const { filas, advertencias, tipo } = matrizDesdeDatosBase({ datos, anio: 2026, mes: 11 });
    expect(tipo).toBe("ADMINISTRATIVO");
    expect(filas.map(f => f.nombre)).toEqual(["LUIS", "SIN HORARIO"]);
    expect(advertencias.sinHorario).toEqual([{ id: 2, nombre: "SIN HORARIO" }]);
    expect(advertencias.choquesHorario).toHaveLength(1);                 // el de «OTRO» no pertenece a este reporte
    expect(advertencias.choquesHorario[0]).toMatchObject({ nombre: "LUIS", solapeMin: 135 });
    expect(advertencias.scansHuerfanos).toEqual([]);                      // 555 es un docente conocido: no es «cédula desconocida»
  });
  it("el payload lleva el tipo", () => {
    const { filas, dias, advertencias } = matrizDesdeDatosBase({ datos, anio: 2026, mes: 11 });
    expect(construirPayload({ sede: "cabimas", tipo: "ADMINISTRATIVO", anio: 2026, mes: 11, filas, dias, advertencias }).tipo).toBe("ADMINISTRATIVO");
    expect(construirPayload({ sede: "cabimas", anio: 2026, mes: 11, filas, dias }).tipo).toBe("DOCENTE");      // por defecto, como antes
  });
  it("en el reporte de DOCENTES, el escaneo de un administrativo conocido tampoco es «cédula desconocida»", () => {
    const d = { tipo: "DOCENTE", trimestres: trim, horarios: [], docentes: [{ id: 1, cedula: "111", nombre: "ANA" }],
      asistencias: [{ cedula_docente: "18341588", nombre_docente: "LUIS", fecha: "2026-11-02", tipo: "ENTRADA", hora_registro: "2026-11-02T08:00:00-04:00" }],
      feriados: [], novedades: [], cedulas_conocidas: ["111", "18341588"], cruce: { admin: [], clases: [] } };
    expect(matrizDesdeDatosBase({ datos: d, anio: 2026, mes: 11 }).advertencias.scansHuerfanos).toEqual([]);
  });
});

describe("formato de 12 horas (solo presentación)", () => {
  const plano = (t) => t.replace(/\u00A0/g, " ");
  it("hora12 convierte HH:MM y minutos", () => {
    expect(plano(hora12("07:30"))).toBe("7:30 a. m.");
    expect(plano(hora12("13:00"))).toBe("1:00 p. m.");
    expect(plano(hora12("17:30:00"))).toBe("5:30 p. m.");
    expect(plano(hora12(1050))).toBe("5:30 p. m.");
  });
  it("mediodía y medianoche", () => {
    expect(plano(hora12("12:00"))).toBe("12:00 p. m.");
    expect(plano(hora12("00:15"))).toBe("12:15 a. m.");
  });
  it("un valor ilegible da texto vacío, no «NaN»", () => {
    expect(hora12("xx")).toBe("");
    expect(hora12(null)).toBe("");
  });
  it("usa espacios duros: «a. m.» no se parte entre líneas", () => {
    expect(hora12("07:30")).toContain("\u00A0");
  });
  it("rango12 de los bloques acordados", () => {
    expect(plano(rango12(BLOQUES_ADMIN.MATUTINO.inicio, BLOQUES_ADMIN.MATUTINO.fin))).toBe("7:30 a. m.–1:00 p. m.");
    expect(plano(rango12(BLOQUES_ADMIN.VESPERTINO.inicio, BLOQUES_ADMIN.VESPERTINO.fin))).toBe("1:00 p. m.–5:30 p. m.");
  });
  it("textoChoque: 24 h por defecto (reporte exportado) y 12 h si se pide", () => {
    const c = { nombre: "ANA", dia: "LUNES", bloque: "MATUTINO", admin: "07:30–13:00", clase: "09:45–12:00", solapeMin: 135, programa: "PNF X" };
    expect(textoChoque(c)).toContain("Lunes matutino 07:30–13:00 choca con una clase 09:45–12:00");
    expect(plano(textoChoque(c, "12h"))).toContain("Lunes matutino 7:30 a. m.–1:00 p. m. choca con una clase 9:45 a. m.–12:00 p. m. (PNF X) — 135 min");
  });
});

describe("horario administrativo FUERA del trimestre de clases (el personal sigue laborando)", () => {
  const trims = [
    { lapso: "3-2026", fecha_inicio: "2026-09-28", fecha_fin: "2026-12-11" },
    { lapso: "1-2027", fecha_inicio: "2027-02-01", fecha_fin: "2027-04-30" },
  ];
  const ana = { id: 1, cedula: "111", nombre: "ANA ADMIN", cargo: "ASISTENTE ADMINISTRATIVO", condicion: "ORDINARIO" };
  const beto = { id: 2, cedula: "222", nombre: "BETO NUNCA TUVO HORARIO" };
  const bloquesLMV = (lapso, id = 1) => LMV.map(d => bq(id, d, "MATUTINO", { lapso }));
  const matriz = (anio, mes, extra) => construirMatrizAdmin({
    personal: [ana], dias: diasLaborablesDelMes(anio, mes), trimestres: trims, feriados: [], novedades: [], asistencias: [], bloques: bloquesLMV("3-2026"), ...extra,
  });
  const celda = (filas, fecha) => filas.find(x => x.nombre === "ANA ADMIN").celdas[fecha];
  const entradaSalida = (fecha) => [scan("111", fecha, "ENTRADA", "07:25"), scan("111", fecha, "SALIDA", "13:05")];

  describe("lapsoAdminDeFecha", () => {
    it("dentro de un trimestre: ese trimestre", () => {
      expect(lapsoAdminDeFecha("2026-11-10", trims)).toBe("3-2026");
      expect(lapsoAdminDeFecha("2027-02-03", trims)).toBe("1-2027");
    });
    it("entre trimestres: el último que ya había empezado", () => {
      expect(lapsoAdminDeFecha("2026-12-14", trims)).toBe("3-2026");
      expect(lapsoAdminDeFecha("2027-01-12", trims)).toBe("3-2026");
    });
    it("antes de que empiece cualquier trimestre: ninguno", () => {
      expect(lapsoAdminDeFecha("2026-09-01", trims)).toBeNull();
      expect(lapsoAdminDeFecha("2026-12-14", [])).toBeNull();
      expect(lapsoAdminDeFecha("2026-12-14", undefined)).toBeNull();
    });
  });

  describe("lapsoEfectivoAdmin", () => {
    it("usa el trimestre propio si la persona tiene horario en él", () => {
      expect(lapsoEfectivoAdmin("1-2027", new Set(["1-2027", "3-2026"]), trims)).toEqual({ lapso: "1-2027", heredado: false });
    });
    it("si no, hereda el último anterior con horario", () => {
      expect(lapsoEfectivoAdmin("1-2027", new Set(["3-2026"]), trims)).toEqual({ lapso: "3-2026", heredado: true });
    });
    it("nunca hereda de un trimestre POSTERIOR ni sin horario alguno", () => {
      expect(lapsoEfectivoAdmin("3-2026", new Set(["1-2027"]), trims)).toEqual({ lapso: null, heredado: false });
      expect(lapsoEfectivoAdmin("1-2027", new Set(), trims)).toEqual({ lapso: null, heredado: false });
      expect(lapsoEfectivoAdmin(null, new Set(["3-2026"]), trims)).toEqual({ lapso: null, heredado: false });
    });
  });

  it("después del cierre del trimestre (14/12) sigue evaluándose con su horario: antes quedaba en blanco", () => {
    const f = matriz(2026, 12, { asistencias: entradaSalida("2026-12-14") });
    expect(celda(f, "2026-12-14")).toMatchObject({ codigo: "N", requiereRevision: false });
    expect(f[0].sinHorario).toBe(false);
  });

  it("sin escaneo, con cobertura de otra persona, es falta (05) también fuera de trimestre", () => {
    const f = matriz(2026, 12, { asistencias: [scan("999", "2026-12-15", "ENTRADA", "07:30")] });
    expect(celda(f, "2026-12-15")).toMatchObject({ codigo: "05", requiereRevision: true });
  });

  it("un mes entero entre trimestres (enero) se evalúa, y no cuenta como horario heredado", () => {
    const f = matriz(2027, 1, { asistencias: entradaSalida("2027-01-11") });
    expect(celda(f, "2027-01-11")).toMatchObject({ codigo: "N" });
    expect(f[0].sinHorario).toBe(false);
    expect(f[0].horarioHeredado).toBeNull();
  });

  it("feriados y novedades siguen mandando fuera de trimestre", () => {
    const f = matriz(2026, 12, {
      feriados: [{ fecha: "2026-12-24", codigo: "09", nombre: "Nochebuena" }],
      novedades: [{ cedula: "V-111", fecha_desde: "2026-12-28", fecha_hasta: "2026-12-29", codigo: "20" }],
      asistencias: [scan("999", "2026-12-28", "ENTRADA", "07:30")],
    });
    expect(celda(f, "2026-12-24").codigo).toBe("09");
    expect(celda(f, "2026-12-28").codigo).toBe("20");
  });

  it("trimestre NUEVO sin horario definido: rige el anterior y se señala como heredado", () => {
    const f = matriz(2027, 2, { asistencias: entradaSalida("2027-02-08") });
    expect(celda(f, "2027-02-08")).toMatchObject({ codigo: "N" });
    expect(f[0].sinHorario).toBe(false);
    expect(f[0].horarioHeredado).toEqual([{ para: "1-2027", de: "3-2026" }]);
  });

  it("al definir el horario del trimestre nuevo, ese reemplaza al heredado", () => {
    // Solo lunes en el trimestre nuevo: el martes deja de tener bloque (en blanco), no se hereda.
    const f = matriz(2027, 2, {
      bloques: [...bloquesLMV("3-2026"), bq(1, "LUNES", "MATUTINO", { lapso: "1-2027" })],
      asistencias: [scan("999", "2027-02-08", "ENTRADA", "07:30"), scan("999", "2027-02-09", "ENTRADA", "07:30")],   // cobertura ambos días
    });
    expect(f[0].horarioHeredado).toBeNull();
    expect(celda(f, "2027-02-09").codigo).toBeNull();          // martes: ya no hay bloque
    expect(celda(f, "2027-02-08")).toMatchObject({ codigo: "05" });   // lunes sí, y hubo cobertura sin su entrada
  });

  it("quien nunca tuvo horario sigue «SIN HORARIO», sin heredar nada", () => {
    const f = construirMatrizAdmin({ personal: [beto], dias: diasLaborablesDelMes(2027, 2), trimestres: trims, bloques: bloquesLMV("3-2026"), asistencias: [], feriados: [], novedades: [] });
    expect(f[0]).toMatchObject({ sinHorario: true, horarioHeredado: null });
  });

  it("calcularAdvertencias informa del horario heredado (id, nombre, de y para)", () => {
    const dd = diasLaborablesDelMes(2027, 2);
    const filas = matriz(2027, 2, { asistencias: entradaSalida("2027-02-08") });
    const av = calcularAdvertencias({ filas, dias: dd, asistencias: entradaSalida("2027-02-08"), feriados: [], cedulasConocidas: ["111"] });
    expect(av.horarioHeredado).toEqual([{ id: 1, nombre: "ANA ADMIN", para: "1-2027", de: "3-2026" }]);
    expect(av.sinHorario).toEqual([]);
  });
});
