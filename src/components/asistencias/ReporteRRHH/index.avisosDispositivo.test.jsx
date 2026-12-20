// @vitest-environment jsdom
// ReporteRRHH — los avisos de dispositivo (0116) aparecen en la pestaña «Excepciones», con o sin reporte generado.
import React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor, cleanup } from "@testing-library/react";

vi.mock("../../../context/SedeContext", () => ({
  useSedeContext: () => ({ sedeActiva: "cabimas", sedes: [{ id: "cabimas", nombre: "Cabimas" }] }),
}));
vi.mock("./PanelNovedades", () => ({ default: () => null }));
vi.mock("./PanelPersonalAdmin", () => ({ default: () => null }));
vi.mock("./api", () => ({
  obtenerReporte: vi.fn(), generarReporte: vi.fn(), revisarCelda: vi.fn(), cambiarEstado: vi.fn(),
  listarFeriados: vi.fn(), listarAlertasDispositivo: vi.fn(),
}));
import * as api from "./api";
import ReporteRRHH from "./index";

const REPORTE = {
  reporte: { id: "r1", estado: "EN_REVISION", advertencias: {}, huella: null },
  filas: [{ cedula: "11111111", nombre: "ZAMORA, ZOE", celdas: {} }],
  dias: [{ fecha: "2026-11-02", dia: 2, letra: "L" }],
};
const TITULO = "Avisos de dispositivo al escanear";

beforeEach(() => {
  vi.clearAllMocks();
  api.listarAlertasDispositivo.mockResolvedValue([]);
});
afterEach(() => cleanup());

describe("ReporteRRHH — avisos de dispositivo", () => {
  it("sin reporte generado igual muestra los avisos del mes (útil con el QR ya activo)", async () => {
    api.obtenerReporte.mockResolvedValue(null);
    render(<ReporteRRHH permisos={{}} showToast={vi.fn()} />);
    expect(await screen.findByText(/Todavía no se ha generado el reporte/)).toBeTruthy();
    expect(await screen.findByText(TITULO)).toBeTruthy();
    await waitFor(() => expect(api.listarAlertasDispositivo).toHaveBeenCalledWith(expect.objectContaining({ sede: "cabimas" })));
  });

  it("con reporte aparecen bajo las excepciones y desaparecen en «Vista del formato»", async () => {
    api.obtenerReporte.mockResolvedValue(REPORTE);
    render(<ReporteRRHH permisos={{}} showToast={vi.fn()} />);
    expect(await screen.findByText(TITULO)).toBeTruthy();
    fireEvent.click(screen.getByRole("tab", { name: /Vista del formato/ }));
    await waitFor(() => expect(screen.queryByText(TITULO)).toBeNull());
    fireEvent.click(screen.getByRole("tab", { name: /Excepciones/ }));
    expect(await screen.findByText(TITULO)).toBeTruthy();
  });
});
