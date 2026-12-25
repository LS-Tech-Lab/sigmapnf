// @vitest-environment jsdom
// PlanillaImprimibleBase — si el navegador bloquea la ventana de impresión, el aviso va en pantalla (UX-75).
import React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";

vi.mock("../../utils/reportePlantilla", () => ({
  plantillaReporte: vi.fn(() => "<html></html>"),
  abrirVentanaImpresion: vi.fn(),
  MARCADOR_MEMBRETE_THEAD: "",
}));
import { abrirVentanaImpresion } from "../../utils/reportePlantilla";
import PlanillaImprimibleBase from "./PlanillaImprimibleBase";

const montar = () => render(<PlanillaImprimibleBase data={[]} getDocName={r => r} getMateriaName={r => r} lapso="3-2026" reporteConfig={{}} />);
const imprimir = () => fireEvent.click(screen.getByRole("button", { name: /imprimir \/ pdf/i }));

beforeEach(() => { vi.clearAllMocks(); vi.spyOn(window, "alert").mockImplementation(() => {}); });
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe("Imprimir planilla", () => {
  it("ventana bloqueada: muestra un aviso accionable en pantalla y NO usa alert()", () => {
    abrirVentanaImpresion.mockReturnValue(false);
    montar(); imprimir();
    const aviso = screen.getByRole("alert");
    expect(aviso.textContent).toMatch(/bloqueó la ventana de impresión/);
    expect(aviso.textContent).toMatch(/Permite las ventanas emergentes/);
    expect(window.alert).not.toHaveBeenCalled();
  });

  it("ventana abierta: no hay aviso", () => {
    abrirVentanaImpresion.mockReturnValue(true);
    montar(); imprimir();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("el aviso desaparece al reintentar con éxito", () => {
    abrirVentanaImpresion.mockReturnValueOnce(false).mockReturnValueOnce(true);
    montar(); imprimir();
    expect(screen.getByRole("alert")).toBeTruthy();
    imprimir();
    expect(screen.queryByRole("alert")).toBeNull();
  });
});
