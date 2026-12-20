// @vitest-environment jsdom
// AvisosDispositivo — avisos del escaneo QR (migración 0116).
import React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, waitFor, cleanup, within } from "@testing-library/react";

vi.mock("./api", () => ({ listarAlertasDispositivo: vi.fn() }));
import * as api from "./api";
import AvisosDispositivo from "./AvisosDispositivo";

const props = { sede: "cabimas", anio: 2026, mes: 11 };
const FILAS = [
  { id: "a1", fecha: "2026-11-09", tipo: "ENTRADA", hora_registro: "2026-11-09T12:31:00Z", cedula: "99999993", nombre: "Ana Prueba", alerta: "HUELLA_COMPARTIDA", detalle: "Este dispositivo se ha usado con 1 cédula(s) distinta(s)." },
  { id: "a2", fecha: "2026-11-10", tipo: "SALIDA", hora_registro: "2026-11-10T21:05:00Z", cedula: "99999994", nombre: "Beto Prueba", alerta: "DISPOSITIVO_NUEVO", detalle: "Primera vez que esta cédula marca desde este dispositivo." },
  { id: "a3", fecha: "2026-11-11", tipo: "ENTRADA", hora_registro: null, cedula: "99999995", nombre: null, alerta: "SIN_HUELLA", detalle: "El registro llegó sin huella de dispositivo." },
];

beforeEach(() => { vi.clearAllMocks(); });
afterEach(() => cleanup());

describe("AvisosDispositivo", () => {
  it("pide los avisos de la sede y el mes indicados", async () => {
    api.listarAlertasDispositivo.mockResolvedValue([]);
    render(<AvisosDispositivo {...props} />);
    await waitFor(() => expect(api.listarAlertasDispositivo).toHaveBeenCalledWith({ sede: "cabimas", anio: 2026, mes: 11 }));
  });

  it("lista cada aviso con persona, registro, etiqueta legible y detalle", async () => {
    api.listarAlertasDispositivo.mockResolvedValue(FILAS);
    render(<AvisosDispositivo {...props} />);
    const f1 = (await screen.findByText("Ana Prueba")).closest("tr");
    expect(within(f1).getByText("Dispositivo compartido")).toBeTruthy();
    expect(within(f1).getByText(/09\/11 entrada/)).toBeTruthy();
    expect(within(f1).getByText(/1 cédula\(s\) distinta\(s\)/)).toBeTruthy();
    const f2 = screen.getByText("Beto Prueba").closest("tr");
    expect(within(f2).getByText("Dispositivo nuevo")).toBeTruthy();
    expect(within(f2).getByText(/10\/11 salida/)).toBeTruthy();
  });

  it("una persona sin nombre o un registro sin hora no rompen la tabla", async () => {
    api.listarAlertasDispositivo.mockResolvedValue([FILAS[2]]);
    render(<AvisosDispositivo {...props} />);
    const fila = (await screen.findByText("Sin huella")).closest("tr");
    expect(within(fila).getByText(/99999995/)).toBeTruthy();
    expect(within(fila).getByText(/11\/11 entrada/)).toBeTruthy();
  });

  it("sin avisos muestra el mensaje tranquilizador", async () => {
    api.listarAlertasDispositivo.mockResolvedValue([]);
    render(<AvisosDispositivo {...props} />);
    expect(await screen.findByText(/No hay avisos de dispositivo este mes/)).toBeTruthy();
  });

  it("si la base rechaza (p. ej. sin permiso) muestra el error y no una tabla vacía engañosa", async () => {
    api.listarAlertasDispositivo.mockRejectedValue({ message: "No tienes permiso para ver los avisos de asistencia de esta sede." });
    render(<AvisosDispositivo {...props} />);
    const alerta = await screen.findByRole("alert");
    expect(alerta.textContent.length).toBeGreaterThan(10);
    expect(screen.queryByText(/No hay avisos de dispositivo este mes/)).toBeNull();
  });

  it("al cambiar de mes descarta la respuesta anterior", async () => {
    let resolver;
    api.listarAlertasDispositivo.mockImplementationOnce(() => new Promise(r => { resolver = r; }));
    api.listarAlertasDispositivo.mockResolvedValueOnce([FILAS[1]]);
    const { rerender } = render(<AvisosDispositivo {...props} />);
    rerender(<AvisosDispositivo {...props} mes={12} />);
    expect(await screen.findByText("Beto Prueba")).toBeTruthy();
    resolver([FILAS[0]]);                                    // llega tarde la del mes anterior
    await new Promise(r => setTimeout(r, 0));
    expect(screen.queryByText("Ana Prueba")).toBeNull();
  });

  it("sin sede no renderiza ni consulta", () => {
    const { container } = render(<AvisosDispositivo {...props} sede="" />);
    expect(container.firstChild).toBeNull();
    expect(api.listarAlertasDispositivo).not.toHaveBeenCalled();
  });
});
