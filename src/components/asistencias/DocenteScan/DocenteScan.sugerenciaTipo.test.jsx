// @vitest-environment jsdom
// DocenteScan — tras marcar la entrada, al volver a elegir se sugiere la salida (UX-72).
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor, cleanup } from "@testing-library/react";

vi.mock("../../../lib/supabase", () => ({ supabase: { from: vi.fn(), rpc: vi.fn() } }));
import { supabase } from "../../../lib/supabase";
import DocenteScan from "./index.jsx";
import { LS_KEY } from "./cedula";
import { fechaHoyVE } from "../../../utils/time";

const guardar = (extra = {}) => localStorage.setItem(LS_KEY, JSON.stringify({
  cedula: "87654321", nombre: "Prof. Luis Rojas", fecha: fechaHoyVE(), guardadoEn: Date.now(), ...extra,
}));
const montar = () => { window.history.pushState({}, "", "/scan?token=qr-token-x"); render(<DocenteScan />); };
const primero = () => screen.getAllByRole("button").find(b => /marcar (entrada|salida)/i.test(b.textContent));

beforeEach(() => {
  vi.clearAllMocks(); localStorage.clear();
  Object.defineProperty(navigator, "onLine", { value: true, writable: true, configurable: true });
  supabase.rpc.mockImplementation((fn) => Promise.resolve(
    fn === "validar_token_qr" ? { data: true, error: null } : { data: { ok: true, tipo: "ENTRADA", mensaje: "ok", horario_hoy: null }, error: null }));
});
afterEach(() => { cleanup(); localStorage.clear(); });

describe("DocenteScan — sugerencia Entrada/Salida", () => {
  it("sin marcas previas, la entrada va primero", async () => {
    montar();
    await screen.findByRole("button", { name: /marcar entrada/i });
    expect(primero().textContent).toMatch(/entrada/i);
  });

  it("al abrir con una entrada de hoy ya registrada en el teléfono, la salida va primero", async () => {
    guardar({ ultimoTipo: "ENTRADA" });
    montar();
    await screen.findByRole("button", { name: /marcar salida/i });
    expect(primero().textContent).toMatch(/salida/i);
  });

  it("una entrada de AYER no cambia la sugerencia", async () => {
    guardar({ ultimoTipo: "ENTRADA", fecha: "2020-01-01" });
    montar();
    await screen.findByRole("button", { name: /marcar entrada/i });
    expect(primero().textContent).toMatch(/entrada/i);
  });

  it("registra la entrada y guarda el tipo; al volver al selector ofrece la salida primero", async () => {
    guardar();                                                   // identidad guardada, sin marca previa
    montar();
    fireEvent.click(await screen.findByRole("button", { name: /marcar entrada/i }));
    fireEvent.click(await screen.findByRole("button", { name: /^confirmar mi entrada$/i }));
    await waitFor(() => expect(supabase.rpc).toHaveBeenCalledWith("registrar_asistencia", expect.objectContaining({ p_tipo: "ENTRADA" })));
    expect(JSON.parse(localStorage.getItem(LS_KEY)).ultimoTipo).toBe("ENTRADA");
    fireEvent.click(await screen.findByRole("button", { name: /registrar otra marca/i }));
    await screen.findByText(/lo habitual ahora es marcar la salida/i);
    expect(primero().textContent).toMatch(/salida/i);
  });

  it("si el registro falla, no se guarda ninguna marca ni cambia la sugerencia", async () => {
    guardar();
    supabase.rpc.mockImplementation((fn) => Promise.resolve(
      fn === "validar_token_qr" ? { data: true, error: null } : { data: { ok: false, codigo: "TOKEN_EXPIRADO", mensaje: "x" }, error: null }));
    montar();
    fireEvent.click(await screen.findByRole("button", { name: /marcar entrada/i }));
    fireEvent.click(await screen.findByRole("button", { name: /^confirmar mi entrada$/i }));
    await screen.findByRole("heading", { level: 2 });
    expect(JSON.parse(localStorage.getItem(LS_KEY)).ultimoTipo).toBeUndefined();
  });
});
