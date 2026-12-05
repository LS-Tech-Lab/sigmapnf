// @vitest-environment jsdom
import React from "react";
import { describe, it, expect, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import HoyPanel from "./HoyPanel";

afterEach(cleanup);

const JUEVES_11AM = new Date("2026-12-03T15:00:00Z"); // 11:00 en Venezuela
const SABADO = new Date("2026-12-05T15:00:00Z");
const fila = (o) => ({ dia: "JUEVES", seccion: "A", trayecto: "1-1", materia: "m1", docente: "d1", aula: null, ...o });
const data = [
  fila({ hora: "7:00AM-8:30AM", clase: "Matemática" }),
  fila({ hora: "10:30AM-12:00PM", clase: "Programación", aula: "Lab 2" }),
  fila({ hora: "2:00PM-3:30PM", clase: "Redes" }),
  fila({ dia: "LUNES", hora: "8:00AM-9:30AM", clase: "Otra" }),
];
const getDocName = () => "Ana Pérez";
const getMateriaName = (m) => `Materia ${m}`;
const base = { getDocName, getMateriaName };

describe("HoyPanel", () => {
  it("destaca la clase en curso con texto, no solo con color", () => {
    render(<HoyPanel data={data} ahora={JUEVES_11AM} {...base} />);
    expect(screen.getByRole("heading", { level: 2, name: /hoy, jueves 3 de diciembre/i })).toBeTruthy();
    expect(screen.getByText("3 clases hoy, 1 en curso ahora.")).toBeTruthy();
    expect(screen.getByText("En curso")).toBeTruthy();
    expect(screen.getByText("Más tarde hoy")).toBeTruthy();
    expect(screen.getByText("Ya terminaron (1)")).toBeTruthy();
    expect(screen.getByText("Lab 2")).toBeTruthy();
  });

  it("fin de semana: explica que no hay clases y cuál es la próxima jornada", () => {
    render(<HoyPanel data={data} ahora={SABADO} {...base} />);
    expect(screen.getByText(/Hoy no hay clases programadas\. La próxima jornada es el lunes, con 1 clase\./)).toBeTruthy();
  });

  it("ofrece ir a Horarios solo si hay manejador", () => {
    let clics = 0;
    const { rerender } = render(<HoyPanel data={data} ahora={JUEVES_11AM} {...base} />);
    expect(screen.queryByText(/Ver todos los horarios/)).toBeNull();
    rerender(<HoyPanel data={data} ahora={JUEVES_11AM} {...base} onGoToHorarios={() => { clics += 1; }} />);
    fireEvent.click(screen.getByText(/Ver todos los horarios/));
    expect(clics).toBe(1);
  });

  it("no renderiza nada sin datos", () => {
    const { container } = render(<HoyPanel data={[]} ahora={JUEVES_11AM} {...base} />);
    expect(container.firstChild).toBeNull();
  });

  it("recorta la lista de próximas clases y deja el resto en un desplegable", () => {
    const muchas = Array.from({ length: 11 }, (_, i) => fila({ hora: "2:00PM-3:30PM", clase: `C${i}`, seccion: String(i).padStart(2, "0") }));
    render(<HoyPanel data={muchas} ahora={JUEVES_11AM} {...base} />);
    expect(screen.getByText("Ver 3 más")).toBeTruthy();
    expect(screen.getByText("Por empezar")).toBeTruthy();
  });
});
