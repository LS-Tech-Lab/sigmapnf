// @vitest-environment jsdom
// PanelNovedades — ahora también para el personal administrativo y con ámbito.
import React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor, cleanup, within } from "@testing-library/react";

vi.mock("./api", () => ({
  listarFeriados: vi.fn(), listarNovedades: vi.fn(), listarPersonasParaNovedades: vi.fn(),
  crearNovedad: vi.fn(), borrarNovedad: vi.fn(), crearFeriado: vi.fn(), borrarFeriado: vi.fn(),
  AMBITOS_NOVEDAD: { TODOS: "Todos los reportes", DOCENTE: "Solo docentes", ADMINISTRATIVO: "Solo administrativos" },
  AMBITO_CORTO: { TODOS: "Todos", DOCENTE: "Docentes", ADMINISTRATIVO: "Administrativos" },
}));
import * as api from "./api";
import PanelNovedades from "./PanelNovedades";

const PERSONAS = [
  { cedula: "30738978", nombre: "Alexny Medina", roles: ["ADMINISTRATIVO"], activo: true },
  { cedula: "22222222", nombre: "Beto Inactivo", roles: ["ADMINISTRATIVO"], activo: false },
  { cedula: "18341588", nombre: "SOLORZANO, LUIS", roles: ["DOCENTE", "ADMINISTRATIVO"], activo: true },
  { cedula: "11111111", nombre: "ZAMORA, ZOE", roles: ["DOCENTE"], activo: true },
];
const props = { sede: "cabimas", anio: 2026, mes: 11, permisos: {}, showToast: vi.fn() };

function preparar(novedades = []) {
  api.listarFeriados.mockResolvedValue([]);
  api.listarNovedades.mockResolvedValue(novedades);
  api.listarPersonasParaNovedades.mockResolvedValue(PERSONAS);
  api.crearNovedad.mockResolvedValue();
}
beforeEach(() => { vi.clearAllMocks(); });
afterEach(() => cleanup());

describe("PanelNovedades", () => {
  it("el selector ofrece docentes y administrativos activos, indicando su rol", async () => {
    preparar();
    render(<PanelNovedades {...props} />);
    const sel = await screen.findByLabelText("Persona");
    await waitFor(() => expect(within(sel).getAllByRole("option").length).toBeGreaterThan(1));
    const ops = within(sel).getAllByRole("option").map(o => o.textContent);
    expect(ops).toContain("Alexny Medina (30738978) · administrativo");
    expect(ops).toContain("SOLORZANO, LUIS (18341588) · docente y administrativo");
    expect(ops).toContain("ZAMORA, ZOE (11111111) · docente");
    expect(ops.some(t => /Beto Inactivo/.test(t))).toBe(false);   // desactivado: no se puede elegir
  });

  it("registrar una novedad a una persona administrativa envía su cédula y el ámbito elegido", async () => {
    preparar();
    render(<PanelNovedades {...props} />);
    const sel = await screen.findByLabelText("Persona");
    await waitFor(() => expect(within(sel).getAllByRole("option").length).toBeGreaterThan(1));
    fireEvent.change(sel, { target: { value: "30738978" } });
    fireEvent.change(screen.getByLabelText("Aplica a"), { target: { value: "ADMINISTRATIVO" } });
    fireEvent.click(sel.closest("form").querySelector("button[type=submit]"));   // el «Agregar» del formulario de novedades
    await waitFor(() => expect(api.crearNovedad).toHaveBeenCalledWith(expect.objectContaining({ sede: "cabimas", cedula: "30738978", codigo: "20", ambito: "ADMINISTRATIVO" })));
  });

  it("por defecto la novedad aplica a todos los reportes", async () => {
    preparar();
    render(<PanelNovedades {...props} />);
    expect((await screen.findByLabelText("Aplica a")).value).toBe("TODOS");
  });

  it("la tabla nombra a la persona (aunque ya esté desactivada) y muestra a qué reporte aplica", async () => {
    preparar([
      { id: 1, cedula: "22222222", fecha_desde: "2026-11-09", fecha_hasta: "2026-11-10", codigo: "20", nota: "Reposo", ambito: "ADMINISTRATIVO" },
      { id: 2, cedula: "V-18341588", fecha_desde: "2026-11-16", fecha_hasta: "2026-11-20", codigo: "20", nota: "", ambito: undefined },
    ]);
    render(<PanelNovedades {...props} />);
    const fila1 = (await screen.findByText("Beto Inactivo")).closest("tr");
    expect(within(fila1).getByText("Administrativos")).toBeTruthy();
    const fila2 = screen.getByText("SOLORZANO, LUIS", { selector: "td" }).closest("tr");   // cédula con «V-» igual se reconoce
    expect(within(fila2).getByText("Todos")).toBeTruthy();                                  // sin ámbito → Todos
  });
});
