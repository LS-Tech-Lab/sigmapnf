// @vitest-environment jsdom
// Perfil del docente: cargo y condición editables, igual que la cédula.

import React from "react";
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor, cleanup } from "@testing-library/react";

import DocentesView from "./DocentesView";

afterEach(cleanup);

const ENTRADA = { dia: "LUNES", hora: "7:00AM-7:45AM", turno: "DIURNO", sheet: "SEC1", trayecto: "1-1", clase: "Programación I\nProf. Ana Ruiz" };

function montar(extra = {}) {
  const props = {
    byDocente: { "ANA RUIZ": [ENTRADA] },
    conflicts: [],
    initialSel: null,
    onConsumeNav: () => {},
    getDocName: (r) => r,
    onSaveDocenteName: null,
    getDocCedula: () => "12345678",
    onSaveDocenteCedula: null,
    getDocPerfil: () => ({ cargo: "", condicion: "" }),
    onSaveDocentePerfil: vi.fn(async () => ({ success: true })),
    modoConsulta: false,
    lapso: "3-2026",
    ...extra,
  };
  render(<DocentesView {...props} />);
  fireEvent.click(screen.getByText("ANA RUIZ"));
  return props;
}

describe("DocentesView — cargo y condición", () => {
  it("sin datos muestra los valores por defecto", () => {
    montar();
    expect(screen.getByText("DOCENTE (por defecto)")).toBeTruthy();
    expect(screen.getByText("sin definir")).toBeTruthy();
  });

  it("muestra el cargo y la condición guardados", () => {
    montar({ getDocPerfil: () => ({ cargo: "PROFESOR AGREGADO", condicion: "CONTRATADO" }) });
    expect(screen.getByText("PROFESOR AGREGADO")).toBeTruthy();
    expect(screen.getByText("Contratado")).toBeTruthy();
  });

  it("editar y guardar manda cargo y condición con la clave del docente", async () => {
    const props = montar();
    fireEvent.click(screen.getByLabelText("Editar cargo y condición"));
    fireEvent.change(screen.getByLabelText("Cargo:"), { target: { value: "Profesor Asociado" } });
    fireEvent.change(screen.getByLabelText("Condición:"), { target: { value: "ORDINARIO" } });
    fireEvent.click(screen.getByRole("button", { name: "Guardar" }));
    await waitFor(() => expect(props.onSaveDocentePerfil).toHaveBeenCalledWith("ANA RUIZ", { cargo: "Profesor Asociado", condicion: "ORDINARIO" }));
    await waitFor(() => expect(screen.queryByLabelText("Cargo:")).toBeNull());
  });

  it("si el guardado falla, el editor sigue abierto", async () => {
    const props = montar({ onSaveDocentePerfil: vi.fn(async () => ({ success: false })) });
    fireEvent.click(screen.getByLabelText("Editar cargo y condición"));
    fireEvent.click(screen.getByRole("button", { name: "Guardar" }));
    await waitFor(() => expect(props.onSaveDocentePerfil).toHaveBeenCalled());
    expect(screen.getByLabelText("Cargo:")).toBeTruthy();
  });

  it("sin permiso de edición no hay botón de editar", () => {
    montar({ onSaveDocentePerfil: null });
    expect(screen.queryByLabelText("Editar cargo y condición")).toBeNull();
  });
});
