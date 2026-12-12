// @vitest-environment jsdom
import React from "react";
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import UserMenu from "./UserMenu";
import { _reiniciarTema, CLAVE_TEMA } from "../utils/tema";

vi.mock("../context/SedeContext", () => ({ useSedeContext: () => ({ sedeActiva: null, sedes: [] }) }));

const montar = () => render(<UserMenu profile={{ nombre: "Ana", email: "a@x.test" }} rolLabel="Coordinador" rolColor="#60A5FA" open onToggle={() => {}} onClose={() => {}} onCambiarPassword={() => {}} onLogout={() => {}} sessionStart={null} />);
beforeEach(() => { _reiniciarTema(); localStorage.clear(); document.documentElement.removeAttribute("data-theme"); });
afterEach(cleanup);

describe("UserMenu — apariencia", () => {
  it("ofrece Claro, Oscuro y Automático con Claro marcado por defecto", () => {
    montar();
    const grupo = screen.getByRole("radiogroup", { name: "Apariencia" });
    expect(grupo).toBeTruthy();
    expect(screen.getByRole("radio", { name: /Claro/ }).getAttribute("aria-checked")).toBe("true");
    expect(screen.getByRole("radio", { name: /Oscuro/ }).getAttribute("aria-checked")).toBe("false");
    expect(screen.getByRole("radio", { name: /Automático/ }).getAttribute("aria-checked")).toBe("false");
  });
  it("elegir Oscuro lo aplica a <html>, lo guarda y actualiza la selección", () => {
    montar();
    fireEvent.click(screen.getByRole("radio", { name: /Oscuro/ }));
    expect(document.documentElement.getAttribute("data-theme")).toBe("dark");
    expect(localStorage.getItem(CLAVE_TEMA)).toBe("oscuro");
    expect(screen.getByRole("radio", { name: /Oscuro/ }).getAttribute("aria-checked")).toBe("true");
    expect(screen.getByRole("radio", { name: /Claro/ }).getAttribute("aria-checked")).toBe("false");
  });
  it("las flechas del teclado mueven la selección (radiogroup) y solo la opción activa es tabulable", () => {
    montar();
    const claro = screen.getByRole("radio", { name: /Claro/ });
    expect(claro.tabIndex).toBe(0);
    expect(screen.getByRole("radio", { name: /Oscuro/ }).tabIndex).toBe(-1);
    fireEvent.keyDown(claro, { key: "ArrowRight" });
    expect(screen.getByRole("radio", { name: /Oscuro/ }).getAttribute("aria-checked")).toBe("true");
    fireEvent.keyDown(screen.getByRole("radio", { name: /Oscuro/ }), { key: "ArrowLeft" });
    expect(screen.getByRole("radio", { name: /Claro/ }).getAttribute("aria-checked")).toBe("true");
    fireEvent.keyDown(screen.getByRole("radio", { name: /Claro/ }), { key: "ArrowLeft" }); // da la vuelta
    expect(screen.getByRole("radio", { name: /Automático/ }).getAttribute("aria-checked")).toBe("true");
  });
});
