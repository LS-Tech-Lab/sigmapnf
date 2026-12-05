// @vitest-environment jsdom
import React from "react";
import { describe, it, expect, afterEach } from "vitest";
import { render, cleanup } from "@testing-library/react";
import useModuloTema from "./useModuloTema";

function Modulo({ nombre }) { useModuloTema(nombre); return null; }

afterEach(() => { cleanup(); delete document.documentElement.dataset.modulo; });

describe("useModuloTema", () => {
  it("marca <html> con el módulo activo y lo limpia al desmontar", () => {
    const { unmount } = render(<Modulo nombre="asistencias" />);
    expect(document.documentElement.dataset.modulo).toBe("asistencias");
    unmount();
    expect(document.documentElement.dataset.modulo).toBeUndefined();
  });
  it("al cambiar de módulo no borra el tema del módulo nuevo", () => {
    const a = render(<Modulo nombre="horarios" />);
    const b = render(<Modulo nombre="admin" />);
    expect(document.documentElement.dataset.modulo).toBe("admin");
    a.unmount();
    expect(document.documentElement.dataset.modulo).toBe("admin");
    b.unmount();
  });
  it("ignora nombres desconocidos", () => {
    render(<Modulo nombre="otro" />);
    expect(document.documentElement.dataset.modulo).toBeUndefined();
  });
});
