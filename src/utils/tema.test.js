// @vitest-environment jsdom
import { describe, it, expect, beforeEach, vi } from "vitest";
import {
  CLAVE_TEMA, normalizarPreferencia, resolverTema, leerPreferencia, guardarPreferencia, aplicarTema,
  obtenerPreferencia, obtenerTema, establecerPreferencia, suscribirTema, _reiniciarTema,
} from "./tema";

const almacen = (inicial = {}) => { const d = { ...inicial }; return { getItem: (k) => (k in d ? d[k] : null), setItem: (k, v) => { d[k] = String(v); }, _d: d }; };

describe("preferencia", () => {
  it("el valor por defecto es claro y valores desconocidos caen en claro", () => {
    expect(normalizarPreferencia(undefined)).toBe("claro");
    expect(normalizarPreferencia("rosa")).toBe("claro");
    expect(normalizarPreferencia("oscuro")).toBe("oscuro");
  });
  it("lee y guarda en el almacenamiento con la clave fija", () => {
    const s = almacen();
    expect(leerPreferencia(s)).toBe("claro");
    guardarPreferencia("auto", s);
    expect(s._d[CLAVE_TEMA]).toBe("auto");
    expect(leerPreferencia(s)).toBe("auto");
  });
  it("si el almacenamiento falla, no lanza y devuelve claro", () => {
    const roto = { getItem() { throw new Error("bloqueado"); }, setItem() { throw new Error("bloqueado"); } };
    expect(leerPreferencia(roto)).toBe("claro");
    expect(() => guardarPreferencia("oscuro", roto)).not.toThrow();
  });
});

describe("resolverTema", () => {
  it.each([["claro", true, "light"], ["claro", false, "light"], ["oscuro", false, "dark"], ["auto", true, "dark"], ["auto", false, "light"], ["x", true, "light"]])(
    "%s con sistema oscuro=%s → %s", (p, sis, esperado) => expect(resolverTema(p, sis)).toBe(esperado));
});

describe("aplicarTema", () => {
  it("marca data-theme y cambia/restaura el color de la barra del navegador", () => {
    document.head.innerHTML = '<meta name="theme-color" content="#0f1a2b">';
    aplicarTema("dark");
    expect(document.documentElement.getAttribute("data-theme")).toBe("dark");
    expect(document.querySelector('meta[name="theme-color"]').getAttribute("content")).toBe("#0b1220");
    aplicarTema("dark"); // idempotente: no pierde el valor original
    aplicarTema("light");
    expect(document.documentElement.getAttribute("data-theme")).toBe("light");
    expect(document.querySelector('meta[name="theme-color"]').getAttribute("content")).toBe("#0f1a2b");
  });
});

describe("almacén reactivo", () => {
  beforeEach(() => { _reiniciarTema(); localStorage.clear(); document.documentElement.removeAttribute("data-theme"); });
  it("arranca en claro, cambia, persiste, aplica y avisa a los suscriptores", () => {
    expect(obtenerPreferencia()).toBe("claro");
    const oyente = vi.fn(); const baja = suscribirTema(oyente);
    establecerPreferencia("oscuro");
    expect(obtenerTema()).toBe("dark");
    expect(localStorage.getItem(CLAVE_TEMA)).toBe("oscuro");
    expect(document.documentElement.getAttribute("data-theme")).toBe("dark");
    expect(oyente).toHaveBeenCalledTimes(1);
    baja(); establecerPreferencia("claro");
    expect(oyente).toHaveBeenCalledTimes(1);
    expect(document.documentElement.getAttribute("data-theme")).toBe("light");
  });
  it("lee la preferencia guardada al iniciar", () => {
    localStorage.setItem(CLAVE_TEMA, "oscuro");
    expect(obtenerPreferencia()).toBe("oscuro");
  });
});
