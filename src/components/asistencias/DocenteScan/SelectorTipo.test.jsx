// @vitest-environment jsdom
// SelectorTipo / sugerirTipo (UX-72) — la marca probable va primero y como botón principal.
import React from "react";
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import SelectorTipo from "./SelectorTipo";
import { sugerirTipo } from "./cedula";
import { fechaHoyVE } from "../../../utils/time";

afterEach(() => cleanup());
const botones = () => screen.getAllByRole("button").map(b => ({ texto: b.textContent.trim(), principal: b.className.includes("scan-btn-primary") }));

describe("SelectorTipo", () => {
  it("por defecto la entrada es la opción principal y va primero", () => {
    render(<SelectorTipo onElegir={vi.fn()} />);
    expect(botones()).toEqual([{ texto: "Marcar Entrada", principal: true }, { texto: "Marcar Salida", principal: false }]);
    expect(screen.getByText(/Debes marcar tu entrada antes/)).toBeTruthy();
  });

  it("si lo sugerido es la salida, pasa a ser la principal y va primero; la entrada sigue disponible", () => {
    const onElegir = vi.fn();
    render(<SelectorTipo onElegir={onElegir} sugerido="SALIDA" />);
    expect(botones()).toEqual([{ texto: "Marcar Salida", principal: true }, { texto: "Marcar Entrada", principal: false }]);
    expect(screen.getByText(/ya marcaste tu entrada/i)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /marcar entrada/i }));
    expect(onElegir).toHaveBeenCalledWith("ENTRADA");
    fireEvent.click(screen.getByRole("button", { name: /marcar salida/i }));
    expect(onElegir).toHaveBeenCalledWith("SALIDA");
  });

  it("un valor desconocido se trata como entrada", () => {
    render(<SelectorTipo onElegir={vi.fn()} sugerido="otra-cosa" />);
    expect(botones()[0].texto).toBe("Marcar Entrada");
  });
});

describe("sugerirTipo", () => {
  const hoy = fechaHoyVE();
  it("entrada marcada hoy → sugiere salida", () => { expect(sugerirTipo({ fecha: hoy, ultimoTipo: "ENTRADA" })).toBe("SALIDA"); });
  it("salida marcada hoy → sugiere entrada (p. ej. quien vuelve por la tarde)", () => { expect(sugerirTipo({ fecha: hoy, ultimoTipo: "SALIDA" })).toBe("ENTRADA"); });
  it("entrada de OTRO día → sugiere entrada (no arrastra el estado de ayer)", () => { expect(sugerirTipo({ fecha: "2020-01-01", ultimoTipo: "ENTRADA" })).toBe("ENTRADA"); });
  it.each([[null], [undefined], [{}], [{ fecha: hoy }]])("sin datos útiles (%j) → entrada", (d) => { expect(sugerirTipo(d)).toBe("ENTRADA"); });
});
