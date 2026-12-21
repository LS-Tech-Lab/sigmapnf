// csvSeguro — inyección de fórmulas en CSV (el «nombre» lo escribe quien escanea el QR público).
import { describe, it, expect } from "vitest";
import { celdaCSV, textoCeldaSegura } from "./csvSeguro";

describe("celdaCSV", () => {
  it.each([
    ["=HYPERLINK(\"http://x\",\"clic\")"], ["+1+1"], ["-2+3"], ["@SUMA(A1)"], ["\t=1+1"], ["\r=1+1"],
  ])("neutraliza %j anteponiendo un apóstrofo", (valor) => {
    const c = celdaCSV(valor);
    expect(c.startsWith(`"'`)).toBe(true);
    expect(textoCeldaSegura(valor)).toBe(`'${valor}`);
  });

  it("deja intacto el texto normal, los acentos y el guion largo de «sin dato»", () => {
    expect(celdaCSV("Ana Pérez")).toBe('"Ana Pérez"');
    expect(celdaCSV("—")).toBe('"—"');
    expect(celdaCSV("12345678")).toBe('"12345678"');
    expect(celdaCSV("✓")).toBe('"✓"');
    expect(celdaCSV("~7h")).toBe('"~7h"');
  });

  it("no altera los números reales, ni siquiera los negativos", () => {
    expect(celdaCSV(5)).toBe('"5"');
    expect(celdaCSV(-5)).toBe('"-5"');
    expect(celdaCSV(0)).toBe('"0"');
  });

  it("null y undefined son celda vacía; las comillas internas se duplican", () => {
    expect(celdaCSV(null)).toBe('""');
    expect(celdaCSV(undefined)).toBe('""');
    expect(celdaCSV('dijo "hola"')).toBe('"dijo ""hola"""');
  });

  it("la comilla se duplica DESPUÉS de neutralizar (no se puede romper la celda para colar otra fórmula)", () => {
    expect(celdaCSV('=1+1","=2+2')).toBe(`"'=1+1"",""=2+2"`);
  });
});
