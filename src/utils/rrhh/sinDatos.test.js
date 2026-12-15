import { describe, it, expect } from "vitest";
import { mesSinDatos } from "./resolverCodigos.js";

const fila = (celdas) => ({ celdas });
const avisos = { totalDiasHabiles: 2, diasSinRegistros: ["2026-11-02", "2026-11-03"] };

describe("mesSinDatos", () => {
  it("sin registros QR y sin códigos en días hábiles → true", () => {
    expect(mesSinDatos([fila({ "2026-11-02": { codigo: null } })], avisos)).toBe(true);
  });
  it("el código de un feriado (día no hábil) no cuenta como dato", () => {
    expect(mesSinDatos([fila({ "2026-11-18": { codigo: "09" } })], avisos)).toBe(true);
  });
  it("una novedad o corrección manual en un día hábil → false", () => {
    expect(mesSinDatos([fila({ "2026-11-03": { codigo: "12" } })], avisos)).toBe(false);
  });
  it("con algún día con registros, o sin días hábiles → false", () => {
    expect(mesSinDatos([], { totalDiasHabiles: 2, diasSinRegistros: ["2026-11-02"] })).toBe(false);
    expect(mesSinDatos([], { totalDiasHabiles: 0, diasSinRegistros: [] })).toBe(false);
    expect(mesSinDatos([], undefined)).toBe(false);
  });
});
