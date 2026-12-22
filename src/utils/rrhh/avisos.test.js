// avisos — qué avisos tiene un reporte RRHH y cómo se listan al autorizar.
import { describe, it, expect } from "vitest";
import { hayAvisos, lineasAvisos } from "./avisos";

describe("hayAvisos", () => {
  it("sin avisos, vacíos o nulos → false", () => {
    expect(hayAvisos(null)).toBe(false);
    expect(hayAvisos(undefined)).toBe(false);
    expect(hayAvisos({})).toBe(false);
    expect(hayAvisos({ diasSinRegistros: [], sinCedula: [], totalDiasHabiles: 20 })).toBe(false);
  });
  it.each(["diasSinRegistros", "sinCedula", "scansHuerfanos", "sinHorario", "choquesHorario", "horarioHeredado"])(
    "un solo %s basta para que haya avisos", (k) => { expect(hayAvisos({ [k]: [{}] })).toBe(true); });
});

describe("lineasAvisos", () => {
  it("no lista los tipos vacíos", () => {
    expect(lineasAvisos(null)).toEqual([]);
    expect(lineasAvisos({ diasSinRegistros: [], sinCedula: [] })).toEqual([]);
  });

  it("singular y plural", () => {
    expect(lineasAvisos({ sinCedula: [{}] })).toEqual(["1 docente sin cédula"]);
    expect(lineasAvisos({ sinCedula: [{}, {}] })).toEqual(["2 docentes sin cédula"]);
    expect(lineasAvisos({ diasSinRegistros: ["a"] })[0]).toMatch(/^1 día sin registros QR/);
  });

  it("incluye los seis tipos, y los choques se marcan como solo advertencia", () => {
    const L = lineasAvisos({
      diasSinRegistros: ["a", "b"], sinCedula: [{}], scansHuerfanos: [{}], sinHorario: [{}], horarioHeredado: [{}], choquesHorario: [{}, {}],
    });
    expect(L).toHaveLength(6);
    expect(L.join("|")).toMatch(/2 días sin registros QR \(quedan en blanco\)/);
    expect(L.join("|")).toMatch(/cédula desconocida en los registros QR/);
    expect(L.join("|")).toMatch(/horario de un trimestre anterior/);
    expect(L[5]).toMatch(/2 choques .*solo advertencia/);
  });
});
