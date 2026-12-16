// @vitest-environment jsdom
// PanelPersonalAdmin — personal administrativo y su horario por trimestre.
// Reglas acordadas: bloques fijos matutino/vespertino, guardado inmediato por toque,
// choque con clases = SOLO advertencia, mismos permisos que docentes.

import React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor, cleanup } from "@testing-library/react";

vi.mock("./api", () => ({
  listarTrimestres: vi.fn(), listarPersonalAdmin: vi.fn(), listarHorariosAdmin: vi.fn(), obtenerCruce: vi.fn(),
  setBloqueAdmin: vi.fn(), guardarPersonalAdmin: vi.fn(), setActivoPersonalAdmin: vi.fn(), copiarHorariosAdmin: vi.fn(),
}));
import * as api from "./api";
import PanelPersonalAdmin from "./PanelPersonalAdmin";

const LUIS = { id: 1, cedula: "18341588", nombre: "SOLORZANO, LUIS", cargo: "COORD. ADMINISTRATIVO", condicion: "ORDINARIO", programa: "", activo: true };
const BETO = { id: 2, cedula: "22222222", nombre: "BETO PEREZ", cargo: "ASISTENTE ADMINISTRATIVO", condicion: null, programa: "", activo: true };
const TRIM = [{ lapso: "3-2026", fecha_inicio: "2026-09-28", fecha_fin: "2026-12-11", estado: "cerrado" }, { lapso: "2-2026", fecha_inicio: "2026-06-01", fecha_fin: "2026-09-20", estado: "cerrado" }];
const TODO = { puedeEditarDocentes: true, puedeEditarHorarios: true };

function preparar({ horarios = [], cruce = { admin: [], clases: [] }, personal = [LUIS, BETO] } = {}) {
  api.listarTrimestres.mockResolvedValue(TRIM);
  api.listarPersonalAdmin.mockResolvedValue(personal);
  api.listarHorariosAdmin.mockResolvedValue(horarios);
  api.obtenerCruce.mockResolvedValue(cruce);
  api.setBloqueAdmin.mockResolvedValue();
}
const boton = (nombre, dia, bloque) => screen.findByRole("button", { name: `${nombre}, ${dia}, ${bloque}` });

beforeEach(() => { vi.clearAllMocks(); });
afterEach(() => cleanup());

describe("PanelPersonalAdmin", () => {
  it("lista al personal y marca «También docente» solo a quien tiene clases con su cédula", async () => {
    preparar({ cruce: { admin: [], clases: [{ cedula: "V-18341588", nombre: "SOLORZANO, LUIS", lapso: "3-2026", dia: "LUNES", hora: "09:45 - 12:00 AM" }] } });
    render(<PanelPersonalAdmin sede="cabimas" permisos={TODO} />);
    expect((await screen.findAllByText("BETO PEREZ")).length).toBeGreaterThan(0);   // tabla de personal + cuadrícula
    expect(await screen.findAllByText("También docente")).toHaveLength(1);   // llega con el cruce, que carga después
  });

  it("la leyenda de bloques está en formato de 12 horas", async () => {
    preparar();
    render(<PanelPersonalAdmin sede="cabimas" permisos={TODO} />);
    await boton("BETO PEREZ", "Lunes", "matutino");
    expect(screen.getByText(/Matutino 7:30 a\. m\.–1:00 p\. m\./)).toBeTruthy();
    expect(screen.getByText(/Vespertino 1:00 p\. m\.–5:30 p\. m\./)).toBeTruthy();
    expect(screen.getByText(/Cada toque se guarda al instante/)).toBeTruthy();
    expect(screen.queryByText(/07:30–13:00|13:00–17:30/)).toBeNull();
  });

  it("cada botón M/V muestra su horario de 12 horas al pasar el cursor, sin cambiar su nombre accesible", async () => {
    preparar();
    render(<PanelPersonalAdmin sede="cabimas" permisos={TODO} />);
    const m = await boton("BETO PEREZ", "Lunes", "matutino");
    const v = await boton("BETO PEREZ", "Lunes", "vespertino");
    const plano = (el) => el.getAttribute("title").replace(/\u00A0/g, " ");
    expect(plano(m)).toBe("Matutino: 7:30 a. m.–1:00 p. m.");
    expect(plano(v)).toBe("Vespertino: 1:00 p. m.–5:30 p. m.");
  });

  it("abre en el trimestre que cubre hoy o, si no hay, el más reciente", async () => {
    preparar();
    render(<PanelPersonalAdmin sede="cabimas" permisos={TODO} />);
    await waitFor(() => expect(api.listarHorariosAdmin).toHaveBeenCalledWith([1, 2], "3-2026"));
  });

  it("un toque en M guarda AL INSTANTE el bloque matutino y queda presionado", async () => {
    preparar();
    render(<PanelPersonalAdmin sede="cabimas" permisos={TODO} />);
    const b = await boton("BETO PEREZ", "Lunes", "matutino");
    expect(b.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(b);
    await waitFor(() => expect(api.setBloqueAdmin).toHaveBeenCalledWith({ personalId: 2, lapso: "3-2026", dia: "LUNES", bloque: "MATUTINO", activo: true }));
    expect(b.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(b);
    await waitFor(() => expect(api.setBloqueAdmin).toHaveBeenLastCalledWith({ personalId: 2, lapso: "3-2026", dia: "LUNES", bloque: "MATUTINO", activo: false }));
    expect(b.getAttribute("aria-pressed")).toBe("false");
  });

  it("si no se pudo guardar, el toque se deshace y se muestra el error", async () => {
    preparar();
    api.setBloqueAdmin.mockRejectedValueOnce(new Error("boom"));
    render(<PanelPersonalAdmin sede="cabimas" permisos={TODO} />);
    const b = await boton("BETO PEREZ", "Martes", "vespertino");
    fireEvent.click(b);
    await waitFor(() => expect(screen.getByRole("alert")).toBeTruthy());
    expect(b.getAttribute("aria-pressed")).toBe("false");
  });

  it("CHOQUE con una clase: solo advierte, y igual guarda (no bloquea)", async () => {
    // Luis da clases los lunes 09:45–12:00; el matutino administrativo (07:30–13:00) las pisa.
    preparar({ cruce: { admin: [], clases: [{ cedula: "18341588", nombre: "SOLORZANO, LUIS", lapso: "3-2026", dia: "LUNES", hora: "09:45 - 12:00 AM", programa: "PNF Informática" }] } });
    render(<PanelPersonalAdmin sede="cabimas" permisos={TODO} />);
    const b = await boton("SOLORZANO, LUIS", "Lunes", "matutino");
    expect(screen.queryByText(/choque/i)).toBeNull();
    fireEvent.click(b);
    expect(await screen.findByText(/1 choque con clases \(advertencia, no impide guardar\)/)).toBeTruthy();
    // Los avisos de la pantalla usan horas de 12 horas (los datos siguen en 24 h).
    expect(screen.getByText(/Lunes matutino 7:30 a\. m\.–1:00 p\. m\. choca con una clase 9:45 a\. m\.–12:00 p\. m\./)).toBeTruthy();
    await waitFor(() => expect(api.setBloqueAdmin).toHaveBeenCalledTimes(1));
    // el vespertino (13:00–17:30) NO choca: tocarse en el borde no cuenta
    fireEvent.click(await boton("SOLORZANO, LUIS", "Lunes", "vespertino"));
    await waitFor(() => expect(api.setBloqueAdmin).toHaveBeenCalledTimes(2));
    expect(screen.getByText(/1 choque con clases/)).toBeTruthy();
  });

  it("un choque que ya estaba guardado se advierte al abrir la pantalla; el aviso desaparece al quitar el bloque", async () => {
    preparar({
      horarios: [{ personal_id: 1, dia: "LUNES", bloque: "MATUTINO", hora_inicio: "07:30", hora_fin: "13:00" }],
      cruce: { admin: [], clases: [{ cedula: "18341588", nombre: "SOLORZANO, LUIS", lapso: "3-2026", dia: "LUNES", hora: "09:45 - 12:00 AM" }] },
    });
    render(<PanelPersonalAdmin sede="cabimas" permisos={TODO} />);
    expect(await screen.findByText(/1 choque con clases/)).toBeTruthy();
    fireEvent.click(await boton("SOLORZANO, LUIS", "Lunes", "matutino"));
    await waitFor(() => expect(screen.queryByText(/choque con clases/)).toBeNull());
  });

  it("sin permiso «Editar horarios» la cuadrícula es de solo lectura", async () => {
    preparar();
    render(<PanelPersonalAdmin sede="cabimas" permisos={{ puedeEditarDocentes: true }} />);
    const b = await boton("BETO PEREZ", "Lunes", "matutino");
    expect(b.disabled).toBe(true);
    expect(screen.getByText(/Solo lectura/)).toBeTruthy();
    fireEvent.click(b);
    expect(api.setBloqueAdmin).not.toHaveBeenCalled();
  });

  it("sin permiso «Editar docentes» no se ofrece el formulario ni las acciones sobre el personal", async () => {
    preparar();
    render(<PanelPersonalAdmin sede="cabimas" permisos={{ puedeEditarHorarios: true }} />);
    await screen.findAllByText("BETO PEREZ");
    expect(screen.queryByRole("button", { name: "Agregar" })).toBeNull();
    expect(screen.queryByRole("button", { name: /Editar a/ })).toBeNull();
  });

  it("registrar a alguien llama a la API con sus datos y limpia el formulario", async () => {
    preparar({ personal: [] });
    api.guardarPersonalAdmin.mockResolvedValue();
    render(<PanelPersonalAdmin sede="cabimas" permisos={TODO} />);
    const nombre = await screen.findByLabelText("Apellidos y nombres");
    fireEvent.change(nombre, { target: { value: "ANA ADMIN" } });
    fireEvent.change(screen.getByLabelText("Cédula"), { target: { value: "V-12.345.678" } });
    fireEvent.click(screen.getByRole("button", { name: "Agregar" }));
    await waitFor(() => expect(api.guardarPersonalAdmin).toHaveBeenCalled());
    expect(api.guardarPersonalAdmin.mock.calls[0][0]).toMatchObject({ sede: "cabimas", nombre: "ANA ADMIN", cedula: "V-12.345.678", cargo: "ASISTENTE ADMINISTRATIVO" });
    await waitFor(() => expect(screen.getByLabelText("Apellidos y nombres").value).toBe(""));
  });

  it("si la cédula no es válida, muestra el mensaje de la API y no limpia el formulario", async () => {
    preparar({ personal: [] });
    api.guardarPersonalAdmin.mockRejectedValueOnce(Object.assign(new Error("La cédula debe tener entre 6 y 9 dígitos (solo números)."), { esRRHH: true }));
    render(<PanelPersonalAdmin sede="cabimas" permisos={TODO} />);
    fireEvent.change(await screen.findByLabelText("Apellidos y nombres"), { target: { value: "ANA ADMIN" } });
    fireEvent.change(screen.getByLabelText("Cédula"), { target: { value: "V-123" } });
    fireEvent.click(screen.getByRole("button", { name: "Agregar" }));
    expect((await screen.findByRole("alert")).textContent).toMatch(/entre 6 y 9 dígitos/);
    expect(screen.getByLabelText("Apellidos y nombres").value).toBe("ANA ADMIN");
  });

  it("desactivar/activar cambia solo el estado: no reenvía ni revalida la cédula", async () => {
    preparar({ personal: [{ ...BETO, cedula: "123" }] });   // dato antiguo con cédula corta: igual se puede desactivar
    api.setActivoPersonalAdmin.mockResolvedValue();
    render(<PanelPersonalAdmin sede="cabimas" permisos={TODO} />);
    fireEvent.click(await screen.findByRole("button", { name: "Desactivar a BETO PEREZ" }));
    await waitFor(() => expect(api.setActivoPersonalAdmin).toHaveBeenCalledWith({ id: 2, activo: false }));
    expect(api.guardarPersonalAdmin).not.toHaveBeenCalled();
  });

  it("una persona desactivada no aparece en la cuadrícula de horarios", async () => {
    preparar({ personal: [LUIS, { ...BETO, activo: false }] });
    render(<PanelPersonalAdmin sede="cabimas" permisos={TODO} />);
    await boton("SOLORZANO, LUIS", "Lunes", "matutino");
    expect(screen.queryByRole("button", { name: /BETO PEREZ, Lunes/ })).toBeNull();
    expect(screen.getByText("Inactivo")).toBeTruthy();
  });

  it("copiar de otro trimestre pide el origen y avisa cuántos bloques copió", async () => {
    preparar();
    api.copiarHorariosAdmin.mockResolvedValue(5);
    const toast = vi.fn();
    render(<PanelPersonalAdmin sede="cabimas" permisos={TODO} showToast={toast} />);
    await boton("BETO PEREZ", "Lunes", "matutino");
    const copiar = screen.getByRole("button", { name: /Copiar al trimestre 3-2026/ });
    expect(copiar.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("Copiar horario de"), { target: { value: "2-2026" } });
    fireEvent.click(copiar);
    await waitFor(() => expect(api.copiarHorariosAdmin).toHaveBeenCalledWith({ personalIds: [1, 2], desde: "2-2026", hacia: "3-2026" }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith("Se copiaron 5 bloques.", "success"));
  });
});
