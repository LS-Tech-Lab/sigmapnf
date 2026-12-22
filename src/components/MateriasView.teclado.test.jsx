// @vitest-environment jsdom
// MateriasView — la lista de materias se puede seleccionar con teclado y lector de pantalla (H6).
import React from "react";
import { describe, it, expect, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import MateriasView from "./MateriasView";

afterEach(() => cleanup());
const fila = (sheet, doc) => ({ dia: "LUNES", hora: "7:00AM-7:45AM", turno: "DIURNO", sheet, trayecto: "1-1", clase: `X\nProf. ${doc}`, docentes: { nombre_raw: doc } });
const BY_MATERIA = { "ALFA": [fila("S1", "Ana Uno")], "BETA": [fila("S2", "Beto Dos")] };
const vista = () => render(<MateriasView byMateria={BY_MATERIA} initialSel={null} onConsumeNav={() => {}} getMateriaName={r => r}
  getDocName={r => r} modoConsulta={false} lapso="2-2026" />);
const item = (n) => screen.getAllByRole("button").find(b => b.className.includes("mv-list-item") && b.textContent.includes(n));

describe("MateriasView — lista operable con teclado", () => {
  it("cada materia es un botón enfocable", () => {
    vista();
    const a = item("ALFA");
    expect(a.getAttribute("tabindex")).toBe("0");
    expect(a.hasAttribute("aria-current")).toBe(false);
  });

  it.each(["Enter", " "])("la tecla %j selecciona la materia y la marca como actual", (k) => {
    vista();
    fireEvent.keyDown(item("BETA"), { key: k });
    expect(item("BETA").getAttribute("aria-current")).toBe("true");
    expect(item("ALFA").hasAttribute("aria-current")).toBe(false);
    expect(screen.getAllByText("Beto Dos").length).toBeGreaterThan(0);
  });

  it("el clic con el ratón sigue funcionando igual", () => {
    vista();
    fireEvent.click(item("ALFA"));
    expect(item("ALFA").getAttribute("aria-current")).toBe("true");
  });
});
