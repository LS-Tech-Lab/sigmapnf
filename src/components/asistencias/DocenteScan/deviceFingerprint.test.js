// @vitest-environment jsdom
// deviceFingerprint — identificador propio por navegador (evita colisiones entre teléfonos iguales).
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { calcularDeviceFingerprint, obtenerIdDispositivo, LS_DEVICE_ID } from "./deviceFingerprint";

vi.mock("../../../utils/logger", () => ({ logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn() } }));

const HEX = /^[0-9a-f]+$/;

beforeEach(() => { localStorage.clear(); });
afterEach(() => { vi.restoreAllMocks(); });

describe("obtenerIdDispositivo", () => {
  it("crea un identificador la primera vez y lo conserva en ese navegador", () => {
    const a = obtenerIdDispositivo();
    expect(a).toMatch(/^[A-Za-z0-9-]{16,64}$/);
    expect(localStorage.getItem(LS_DEVICE_ID)).toBe(a);
    expect(obtenerIdDispositivo()).toBe(a);
  });

  it("navegadores distintos (almacenamiento vacío) reciben identificadores distintos", () => {
    const a = obtenerIdDispositivo();
    localStorage.clear();
    expect(obtenerIdDispositivo()).not.toBe(a);
  });

  it("un valor guardado con formato raro se descarta y se reemplaza", () => {
    localStorage.setItem(LS_DEVICE_ID, "x; DROP TABLE");
    const id = obtenerIdDispositivo();
    expect(id).not.toBe("x; DROP TABLE");
    expect(id).toMatch(/^[A-Za-z0-9-]{16,64}$/);
  });

  it("sin almacenamiento disponible devuelve vacío en lugar de fallar", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => { throw new Error("bloqueado"); });
    expect(obtenerIdDispositivo()).toBe("");
  });

  it("sin crypto.randomUUID usa getRandomValues, y sin crypto un respaldo válido", () => {
    vi.stubGlobal("crypto", { getRandomValues: (a) => a.fill(171) });
    expect(obtenerIdDispositivo()).toBe("ab".repeat(16));
    localStorage.clear();
    vi.stubGlobal("crypto", undefined);
    expect(obtenerIdDispositivo()).toMatch(/^[A-Za-z0-9-]{16,64}$/);
    vi.unstubAllGlobals();
  });
});

describe("calcularDeviceFingerprint", () => {
  it("es estable en el mismo navegador", async () => {
    const a = await calcularDeviceFingerprint();
    const b = await calcularDeviceFingerprint();
    expect(a).toBe(b);
    expect(a).toMatch(HEX);
  });

  it("dos navegadores con exactamente los mismos datos genéricos YA NO colisionan", async () => {
    const navegador1 = await calcularDeviceFingerprint();
    localStorage.clear();                       // otro teléfono del mismo modelo: mismos user agent, pantalla, etc.
    const navegador2 = await calcularDeviceFingerprint();
    expect(navegador1).not.toBe(navegador2);
  });

  it("si el navegador no deja guardar el identificador sigue devolviendo una huella", async () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => { throw new Error("bloqueado"); });
    const f = await calcularDeviceFingerprint();
    expect(f).toMatch(HEX);
    expect(f.length).toBeGreaterThan(0);
  });

  it("con crypto.subtle entrega SHA-256 (64 hex) y sin ella el respaldo corto", async () => {
    const original = Object.getOwnPropertyDescriptor(window, "crypto");
    Object.defineProperty(window, "crypto", { configurable: true, value: { ...globalThis.crypto, subtle: undefined, randomUUID: () => "11111111-2222-3333-4444-555555555555" } });
    try {
      const sinSubtle = await calcularDeviceFingerprint();
      expect(sinSubtle).toMatch(HEX);
      expect(sinSubtle.length).toBeLessThan(64);       // djb2
    } finally {
      if (original) Object.defineProperty(window, "crypto", original); else delete window.crypto;
    }
  });
});
