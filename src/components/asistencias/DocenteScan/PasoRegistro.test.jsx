// @vitest-environment jsdom
// PasoRegistro — el resultado del registro se anuncia (foco al título) y las acciones secundarias son tocables.
import React from "react";
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import PasoRegistro from "./PasoRegistro";

afterEach(() => cleanup());
const base = { tipo: "ENTRADA", cedula: "12345678", nombre: "Ana Pérez", datosGuardados: { cedula: "12345678", nombre: "Ana Pérez", ts: Date.now() },
  loading: false, onConfirmar: vi.fn(), onCambiarDatos: vi.fn(), onVolverTipo: vi.fn(), onVolverASelectorTipo: vi.fn() };

describe("PasoRegistro — anuncio del resultado (H2)", () => {
  it("éxito: el título recibe el foco para que el lector de pantalla lo lea", () => {
    render(<PasoRegistro {...base} paso="resultado" resultado={{ ok: true, tipo: "ENTRADA", mensaje: "Entrada registrada correctamente.", horario_hoy: null, dia_semana: null }} />);
    const h = screen.getByRole("heading", { level: 2, name: "¡Registro exitoso!" });
    expect(document.activeElement).toBe(h);
    expect(h.getAttribute("tabindex")).toBe("-1");
  });

  it("error: también se enfoca y muestra el motivo", () => {
    render(<PasoRegistro {...base} paso="resultado" resultado={{ ok: false, codigo: "YA_REGISTRADO", mensaje: "Tu entrada ya fue registrada hoy." }} />);
    expect(document.activeElement).toBe(screen.getByRole("heading", { level: 2, name: "Ya registraste tu entrada hoy" }));
    expect(screen.getByText("Tu entrada ya fue registrada hoy.")).toBeTruthy();
  });

  it("QR vencido con datos guardados: pide escanear de nuevo y también enfoca el título", () => {
    render(<PasoRegistro {...base} paso="resultado" resultado={{ ok: false, codigo: "TOKEN_EXPIRADO", mensaje: "x" }} />);
    const h = screen.getByRole("heading", { level: 2, name: /Escanea el código QR para registrar tu entrada/ });
    expect(document.activeElement).toBe(h);
  });

  it("en la pantalla de confirmación no se roba el foco", () => {
    render(<PasoRegistro {...base} paso="confirmar" resultado={null} />);
    expect(screen.queryByRole("heading", { level: 2 })).toBeNull();
    expect(document.activeElement).toBe(document.body);
  });
});

describe("Acciones secundarias del escaneo (H1)", () => {
  const css = readFileSync(resolve(process.cwd(), "src/components/asistencias/DocenteScan/DocenteScan.css"), "utf8");
  const bloque = (sel) => { const m = css.match(new RegExp(`(?:^|\\n)${sel.replace(".", "\\.")}\\s*\\{([^}]*)\\}`)); return m ? m[1] : ""; };

  it.each([".scan-link-btn", ".scan-corregir-btn", ".scan-cambiar-datos-btn", ".scan-tipo-link-sm"])(
    "%s mide al menos 44 px de alto y no baja de 14 px de letra", (sel) => {
      const b = bloque(sel);
      expect(b).toMatch(/min-height:\s*44px/);
      expect(b).toMatch(/padding:\s*10px 14px/);
      expect(b).not.toMatch(/font-size:\s*var\(--font-size-1[0-3]\)/);
    });

  it("la pantalla de confirmación muestra «No soy yo» y «Cambiar tipo» como botones reales", () => {
    render(<PasoRegistro {...base} paso="confirmar" resultado={null} />);
    expect(screen.getByRole("button", { name: /No soy yo/ }).className).toContain("scan-cambiar-datos-btn");
    expect(screen.getByRole("button", { name: /Cambiar tipo de registro/ }).className).toContain("scan-tipo-link-sm");
  });
});
