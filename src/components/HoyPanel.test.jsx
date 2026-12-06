// @vitest-environment jsdom
import React from "react";
import { describe, it, expect, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import HoyPanel from "./HoyPanel";

afterEach(cleanup);

const JUEVES_11AM = new Date("2026-12-03T15:00:00Z"); // 11:00 en Venezuela
const SABADO = new Date("2026-12-05T15:00:00Z");
const fila = (o) => ({ dia: "JUEVES", seccion: "A", trayecto: "1-1", aula: null, docentes: { nombre_raw: "ANA PEREZ" }, materias: { nombre_raw: "MATEMATICA" }, ...o });
const data = [
  fila({ hora: "7:00AM-8:30AM", clase: "Matemática" }),
  fila({ hora: "10:30AM-12:00PM", clase: "Programación", aula: "Lab 2" }),
  fila({ hora: "2:00PM-3:30PM", clase: "Redes" }),
  fila({ dia: "LUNES", hora: "8:00AM-9:30AM", clase: "Otra" }),
];
const getDocName = (k) => `Doc ${k}`;
const getMateriaName = (k) => `Materia ${k}`;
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

  it("resuelve docente y materia como el resto de la app: join de la BD o, en filas antiguas, el texto de `clase`", () => {
    const filas = [
      fila({ hora: "10:30AM-12:00PM", clase: "x" }),
      fila({ hora: "2:00PM-3:30PM", docentes: null, materias: null, clase: "REDES\nPROF. LUIS DIAZ", seccion: "B" }),
    ];
    render(<HoyPanel data={filas} ahora={JUEVES_11AM} {...base} />);
    expect(screen.getByText("Materia MATEMATICA")).toBeTruthy();
    expect(screen.getByText("Doc ANA PEREZ")).toBeTruthy();
    expect(screen.getByText("Materia REDES")).toBeTruthy();
    expect(screen.getByText("Doc LUIS DIAZ")).toBeTruthy();
    expect(screen.queryByText("Docente sin asignar")).toBeNull();
  });

  it("identifica la sección con el nombre de la hoja cuando el encabezado venía vacío", () => {
    render(<HoyPanel data={[fila({ hora: "2:00PM-3:30PM", seccion: "", sheet: "4511121" })]} ahora={JUEVES_11AM} {...base} />);
    expect(screen.getByText("Sección 4511121")).toBeTruthy();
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
