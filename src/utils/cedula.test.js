import { describe, it, expect } from "vitest";
import { normalizarCedula, cedulaTieneFormatoValido, MSG_CEDULA_INVALIDA } from "./cedula";

describe("normalizarCedula", () => {
  it.each([
    ["V-5174134", "5174134"],
    ["v5174134", "5174134"],
    ["5174134", "5174134"],
    [" V-12.345.678 ", "12345678"],
    ["E-87654321", "87654321"],
  ])("%s → %s", (entrada, esperado) => {
    expect(normalizarCedula(entrada)).toBe(esperado);
  });

  it("tolera null/undefined/número sin lanzar", () => {
    expect(normalizarCedula(null)).toBe("");
    expect(normalizarCedula(undefined)).toBe("");
    expect(normalizarCedula(5174134)).toBe("5174134");
  });
});

describe("cedulaTieneFormatoValido", () => {
  it("acepta de 6 a 9 dígitos", () => {
    for (const c of ["123456", "5174134", "12345678", "123456789"]) {
      expect(cedulaTieneFormatoValido(c)).toBe(true);
    }
  });

  it("rechaza vacío, muy corto, muy largo y no numérico", () => {
    for (const c of ["", "12345", "1234567890", "V1234567", "12 345 678"]) {
      expect(cedulaTieneFormatoValido(c)).toBe(false);
    }
  });
});

describe("MSG_CEDULA_INVALIDA", () => {
  it("indica el rango de dígitos", () => {
    expect(MSG_CEDULA_INVALIDA).toMatch(/entre 6 y 9 dígitos/);
  });
});
