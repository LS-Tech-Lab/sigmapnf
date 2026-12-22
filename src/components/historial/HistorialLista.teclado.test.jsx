// @vitest-environment jsdom
// HistorialLista — la cabecera de cada trimestre se expande con teclado y anuncia su estado (H6).
import React from "react";
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, fireEvent, cleanup } from "@testing-library/react";
import HistorialLista from "./HistorialLista";

afterEach(() => cleanup());
const T = { lapso: "1-2026", fecha_inicio: "2026-01-12", fecha_fin: "2026-03-27", total_horarios: 10, total_docentes: 4 };
const montar = (extra = {}) => {
  const p = { busqueda: "", setBusqueda: vi.fn(), loading: false, filtrados: [T], expandido: null, setExpandido: vi.fn(), detalles: {}, loadingDet: false,
    lapsoActivo: "2-2026", cargarDetalle: vi.fn(), onCambiarLapso: vi.fn(), onEditarFechas: vi.fn(), modoConsulta: false, ...extra };
  const r = render(<HistorialLista {...p} />);
  return { ...r, p, cab: r.container.querySelector(".hist-card__header") };
};

describe("HistorialLista — cabecera expandible", () => {
  it("es un botón enfocable que anuncia que está colapsado", () => {
    const { cab } = montar();
    expect(cab.getAttribute("role")).toBe("button");
    expect(cab.getAttribute("tabindex")).toBe("0");
    expect(cab.getAttribute("aria-expanded")).toBe("false");
  });

  it.each(["Enter", " "])("con %j carga el detalle del trimestre", (k) => {
    const { cab, p } = montar();
    fireEvent.keyDown(cab, { key: k });
    expect(p.cargarDetalle).toHaveBeenCalledWith("1-2026");
  });

  it("si ya está abierto, la tecla lo cierra y aria-expanded es true", () => {
    const { cab, p } = montar({ expandido: "1-2026", detalles: { "1-2026": { materias: [], docentes: [] } } });
    expect(cab.getAttribute("aria-expanded")).toBe("true");
    fireEvent.keyDown(cab, { key: "Enter" });
    expect(p.setExpandido).toHaveBeenCalledWith(null);
  });
});
