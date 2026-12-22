// teclado — propsBoton: elementos no nativos operables con teclado y lector de pantalla.
import { describe, it, expect, vi } from "vitest";
import { propsBoton } from "./teclado";

const tecla = (key, propio = true) => {
  const el = {};
  return { key, preventDefault: vi.fn(), target: el, currentTarget: propio ? el : {} };
};

describe("propsBoton", () => {
  it("expone rol de botón, foco por Tab y el onClick", () => {
    const fn = vi.fn();
    const p = propsBoton(fn);
    expect(p.role).toBe("button");
    expect(p.tabIndex).toBe(0);
    expect(p.onClick).toBe(fn);
  });

  it.each(["Enter", " "])("la tecla %j activa la acción y evita el desplazamiento de página", (k) => {
    const fn = vi.fn(); const e = tecla(k);
    propsBoton(fn).onKeyDown(e);
    expect(fn).toHaveBeenCalledTimes(1);
    expect(e.preventDefault).toHaveBeenCalled();
  });

  it("otras teclas no hacen nada", () => {
    const fn = vi.fn();
    for (const k of ["Tab", "a", "Escape", "ArrowDown"]) propsBoton(fn).onKeyDown(tecla(k));
    expect(fn).not.toHaveBeenCalled();
  });

  it("no intercepta teclas que vienen de un control interactivo anidado", () => {
    const fn = vi.fn(); const e = tecla("Enter", false);
    propsBoton(fn).onKeyDown(e);
    expect(fn).not.toHaveBeenCalled();
    expect(e.preventDefault).not.toHaveBeenCalled();
  });

  it("acepta atributos extra (aria-*), que pueden sobrescribir los por defecto", () => {
    const p = propsBoton(() => {}, { "aria-expanded": true, tabIndex: -1 });
    expect(p["aria-expanded"]).toBe(true);
    expect(p.tabIndex).toBe(-1);
  });
});
