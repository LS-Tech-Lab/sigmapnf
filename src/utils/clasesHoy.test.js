import { describe, it, expect } from "vitest";
import { ahoraVE, rangoMinutos, clasesDeHoy, claveDocente, claveMateria } from "./clasesHoy";

// Jueves 3 dic 2026, 11:00 en Venezuela (UTC-4) = 15:00 UTC
const JUEVES_11AM = new Date("2026-12-03T15:00:00Z");

describe("ahoraVE", () => {
  it("calcula día y minutos en hora de Venezuela", () => {
    expect(ahoraVE(JUEVES_11AM)).toEqual({ fechaISO: "2026-12-03", dia: "JUEVES", minutos: 660 });
  });
  it("no adelanta el día cuando UTC ya cambió pero Venezuela no (10:00pm VE)", () => {
    const r = ahoraVE(new Date("2026-12-04T02:00:00Z"));
    expect(r.dia).toBe("JUEVES");
    expect(r.minutos).toBe(22 * 60);
  });
  it("medianoche en Venezuela es minuto 0 del día nuevo", () => {
    const r = ahoraVE(new Date("2026-12-04T04:00:00Z"));
    expect(r.dia).toBe("VIERNES");
    expect(r.minutos).toBe(0);
  });
});

describe("rangoMinutos", () => {
  it("lee un rango con AM/PM completo", () => {
    expect(rangoMinutos("3:15PM-5:30PM")).toMatchObject({ inicio: 15 * 60 + 15, fin: 17 * 60 + 30 });
  });
  it("lee el formato abreviado sin AM/PM en el inicio", () => {
    expect(rangoMinutos("3:15-5:30PM")).toMatchObject({ inicio: 15 * 60 + 15, fin: 17 * 60 + 30 });
  });
  it("devuelve null si la hora es ilegible", () => {
    expect(rangoMinutos("")).toBeNull();
    expect(rangoMinutos("por definir")).toBeNull();
  });
});

const fila = (o) => ({ dia: "JUEVES", seccion: "A", trayecto: "1-1", ...o });

describe("clasesDeHoy", () => {
  const data = [
    fila({ hora: "7:00AM-8:30AM", clase: "pasada" }),
    fila({ hora: "10:30AM-12:00PM", clase: "en curso" }),
    fila({ hora: "2:00PM-3:30PM", clase: "siguiente B", seccion: "B" }),
    fila({ hora: "2:00PM-3:30PM", clase: "siguiente A", seccion: "A" }),
    fila({ hora: "por definir", clase: "sin hora" }),
    fila({ dia: "LUNES", hora: "8:00AM-9:30AM", clase: "otro día" }),
  ];

  it("clasifica por estado y ordena por hora y sección", () => {
    const r = clasesDeHoy(data, { dia: "JUEVES", minutos: 660 });
    expect(r.total).toBe(5);
    expect(r.terminadas.map((c) => c.clase)).toEqual(["pasada"]);
    expect(r.enCurso.map((c) => c.clase)).toEqual(["en curso"]);
    expect(r.siguientes.map((c) => c.clase)).toEqual(["siguiente A", "siguiente B", "sin hora"]);
    expect(r.proximoDia).toBeNull();
  });

  it("una clase que termina exactamente ahora ya cuenta como terminada", () => {
    const r = clasesDeHoy(data, { dia: "JUEVES", minutos: 12 * 60 });
    expect(r.enCurso).toHaveLength(0);
    expect(r.terminadas.map((c) => c.clase)).toContain("en curso");
  });

  it("fin de semana: sin clases hoy y propone el próximo día con clases", () => {
    const r = clasesDeHoy(data, { dia: "SÁBADO", minutos: 600 });
    expect(r.total).toBe(0);
    expect(r.proximoDia).toEqual({ dia: "LUNES", total: 1 });
  });

  it("acepta el día sin importar mayúsculas y datos vacíos", () => {
    expect(clasesDeHoy(data, { dia: "jueves", minutos: 0 }).total).toBe(5);
    expect(clasesDeHoy([], { dia: "JUEVES", minutos: 0 })).toMatchObject({ total: 0, proximoDia: null });
    expect(clasesDeHoy(undefined, { dia: "JUEVES", minutos: 0 }).total).toBe(0);
  });
});

describe("claveDocente / claveMateria", () => {
  it("priorizan el join de la base de datos", () => {
    const r = { docentes: { nombre_raw: "ANA PEREZ" }, materias: { nombre_raw: "MATEMATICA" }, clase: "OTRA\nPROF. LUIS DIAZ" };
    expect(claveDocente(r)).toBe("ANA PEREZ");
    expect(claveMateria(r)).toBe("MATEMATICA");
  });
  it("caen al texto de `clase` en filas antiguas sin vínculo", () => {
    const r = { docentes: null, materias: null, clase: "REDES\nPROF. LUIS DIAZ" };
    expect(claveDocente(r)).toBe("LUIS DIAZ");
    expect(claveMateria(r)).toBe("REDES");
  });
  it("devuelven null si no hay de dónde sacarlos", () => {
    expect(claveDocente({})).toBeNull();
    expect(claveMateria({ clase: "" })).toBeNull();
  });
});
