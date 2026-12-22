// @vitest-environment jsdom
// PasoValidacionCedula — la cédula se pide solo con números (H4): coherente con lo que el sistema acepta.
import React from "react";
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import PasoValidacionCedula from "./PasoValidacionCedula";
import { normalizarCedula, cedulaTieneFormatoValido } from "./cedula";

afterEach(() => cleanup());
const props = { paso: "formulario", tipo: "ENTRADA", cedula: "", nombre: "", errorCedula: "", docenteEncontrado: false, buscandoDocente: false,
  datosNuevos: null, loading: false, borradorRecuperado: false, onDescartarBorrador: vi.fn(), onCedulaChange: vi.fn(), onNombreChange: vi.fn(),
  onSubmit: vi.fn(e => e.preventDefault()), onConfirmarNuevo: vi.fn(), onCorregirNuevo: vi.fn(), onVolverTipo: vi.fn() };

describe("PasoValidacionCedula — campo de cédula", () => {
  it("usa el teclado numérico, sin pedir prefijo ni guion", () => {
    render(<PasoValidacionCedula {...props} />);
    const c = screen.getByLabelText(/cédula de identidad/i);
    expect(c.getAttribute("inputmode")).toBe("numeric");
    expect(c.getAttribute("placeholder")).toBe("12345678");
    expect(screen.getByText(/Solo números, sin puntos ni letras/)).toBeTruthy();
    expect(screen.queryByText(/V-12345678|E-87654321|después del guion/)).toBeNull();
  });

  it("sigue aceptando lo pegado con prefijo, porque el sistema lo normaliza a dígitos", () => {
    const onCedulaChange = vi.fn();
    render(<PasoValidacionCedula {...props} onCedulaChange={onCedulaChange} />);
    fireEvent.change(screen.getByLabelText(/cédula de identidad/i), { target: { value: "V-12345678" } });
    expect(onCedulaChange).toHaveBeenCalled();
    expect(normalizarCedula("V-12.345.678")).toBe("12345678");
    expect(cedulaTieneFormatoValido(normalizarCedula("V-12345678"))).toBe(true);
    expect(cedulaTieneFormatoValido(normalizarCedula("E-87654321"))).toBe(true);
  });
});
