// @vitest-environment jsdom
// ReporteRRHH — «Autorizar» (acción irreversible) usa el modal propio, lista los avisos y no usa window.confirm.
import React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor, cleanup, within } from "@testing-library/react";

vi.mock("../../../context/SedeContext", () => ({
  useSedeContext: () => ({ sedeActiva: "cabimas", sedes: [{ id: "cabimas", nombre: "Cabimas" }] }),
}));
vi.mock("./PanelNovedades", () => ({ default: () => null }));
vi.mock("./PanelPersonalAdmin", () => ({ default: () => null }));
vi.mock("./AvisosDispositivo", () => ({ default: () => null }));
vi.mock("./api", () => ({
  obtenerReporte: vi.fn(), generarReporte: vi.fn(), revisarCelda: vi.fn(), cambiarEstado: vi.fn(),
  listarFeriados: vi.fn(), listarAlertasDispositivo: vi.fn(),
}));
import * as api from "./api";
import ReporteRRHH from "./index";

const reporte = (advertencias) => ({
  reporte: { id: "r1", estado: "LISTO", advertencias, huella: null },
  filas: [{ cedula: "11111111", nombre: "ZAMORA, ZOE", celdas: {} }],
  dias: [{ fecha: "2026-11-02", dia: 2, letra: "L" }],
});
const PERMISOS = { puedeAutorizarReporteRRHH: true };
const abrir = async () => {
  render(<ReporteRRHH permisos={PERMISOS} showToast={vi.fn()} />);
  fireEvent.click(await screen.findByRole("button", { name: /^Autorizar$/ }));
  return await screen.findByRole("alertdialog");
};

beforeEach(() => {
  vi.clearAllMocks();
  api.cambiarEstado.mockResolvedValue({});
  api.listarFeriados.mockResolvedValue([]);
  vi.spyOn(window, "confirm").mockReturnValue(true);
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe("Autorizar reporte RRHH", () => {
  it("abre el modal con los avisos y NO autoriza todavía ni usa window.confirm", async () => {
    api.obtenerReporte.mockResolvedValue(reporte({ diasSinRegistros: ["2026-11-02"], totalDiasHabiles: 20, sinCedula: [{ nombre: "A" }, { nombre: "B" }] }));
    const dlg = await abrir();
    expect(within(dlg).getByText("¿Autorizar este reporte?")).toBeTruthy();
    expect(dlg.textContent).toMatch(/BLOQUEADO/);
    expect(dlg.textContent).toMatch(/1 día sin registros QR/);
    expect(dlg.textContent).toMatch(/2 docentes sin cédula/);
    expect(dlg.textContent).toMatch(/confirmas que los revisaste/);
    expect(window.confirm).not.toHaveBeenCalled();
    expect(api.cambiarEstado).not.toHaveBeenCalled();
  });

  it("Cancelar cierra el modal sin autorizar", async () => {
    api.obtenerReporte.mockResolvedValue(reporte({ sinCedula: [{ nombre: "A" }] }));
    const dlg = await abrir();
    fireEvent.click(within(dlg).getByRole("button", { name: "Cancelar" }));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect(api.cambiarEstado).not.toHaveBeenCalled();
  });

  it("con avisos, confirmar autoriza reconociéndolos", async () => {
    api.obtenerReporte.mockResolvedValue(reporte({ sinCedula: [{ nombre: "A" }] }));
    const dlg = await abrir();
    fireEvent.click(within(dlg).getByRole("button", { name: "Autorizar y bloquear" }));
    await waitFor(() => expect(api.cambiarEstado).toHaveBeenCalledWith({ reporteId: "r1", estado: "AUTORIZADO", datos: { reconoce_advertencias: true } }));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
  });

  it("sin avisos no muestra la lista ni envía el reconocimiento", async () => {
    api.obtenerReporte.mockResolvedValue(reporte({}));
    const dlg = await abrir();
    expect(dlg.textContent).not.toMatch(/avisos sobre los datos/);
    fireEvent.click(within(dlg).getByRole("button", { name: "Autorizar y bloquear" }));
    await waitFor(() => expect(api.cambiarEstado).toHaveBeenCalledWith({ reporteId: "r1", estado: "AUTORIZADO", datos: {} }));
  });
});
