// @vitest-environment jsdom
// DocenteScan — validación del token QR antes de mostrar los datos guardados (migración 0118).
//
// Antes la pantalla consultaba la tabla qr_sessions con la clave anon y filtraba por una columna que no
// existe (`activo`): la consulta fallaba siempre y, con conexión, el docente recurrente nunca veía la
// pantalla de «confirmar con un toque». Ahora usa la RPC pública validar_token_qr.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor, cleanup, act } from "@testing-library/react";

vi.mock("../../../lib/supabase", () => ({ supabase: { from: vi.fn(), rpc: vi.fn() } }));
import { supabase } from "../../../lib/supabase";
import DocenteScan from "./index.jsx";
import { LS_KEY } from "./cedula";

const guardar = () => localStorage.setItem(LS_KEY, JSON.stringify({
  cedula: "87654321", nombre: "Prof. Luis Rojas", fecha: new Date().toISOString().slice(0, 10), guardadoEn: Date.now(),
}));
const abrir = async () => {
  window.history.pushState({}, "", "/scan?token=qr-token-x");
  render(<DocenteScan />);
  fireEvent.click(await screen.findByRole("button", { name: /marcar entrada/i }));
};
const rpcValidar = (resultado) => supabase.rpc.mockImplementation((fn) => {
  if (fn === "validar_token_qr") return typeof resultado === "function" ? resultado() : Promise.resolve(resultado);
  return Promise.resolve({ data: { encontrado: false }, error: null });
});
const MUESTRA_CONFIRMAR = /confirma que eres tú para continuar/i;

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  Object.defineProperty(navigator, "onLine", { value: true, writable: true, configurable: true });
  supabase.from.mockImplementation(() => { throw new Error("la pantalla pública no debe leer tablas"); });
});
afterEach(() => { cleanup(); localStorage.clear(); vi.useRealTimers(); });

describe("DocenteScan — validación del token QR", () => {
  it("token vigente: muestra los datos guardados para confirmar con un toque", async () => {
    guardar(); rpcValidar({ data: true, error: null });
    await abrir();
    expect(await screen.findByText(MUESTRA_CONFIRMAR)).toBeTruthy();
    expect(screen.getByText("Prof. Luis Rojas")).toBeTruthy();
    expect(supabase.rpc).toHaveBeenCalledWith("validar_token_qr", { p_token: "qr-token-x" });
  });

  it("nunca lee la tabla qr_sessions (anon no puede)", async () => {
    guardar(); rpcValidar({ data: true, error: null });
    await abrir();
    await screen.findByText(MUESTRA_CONFIRMAR);
    expect(supabase.from).not.toHaveBeenCalled();
  });

  it("token vencido o de otro día (la RPC responde false): NO muestra los datos de quien usó antes el teléfono, pide el formulario", async () => {
    guardar(); rpcValidar({ data: false, error: null });
    await abrir();
    expect(await screen.findByLabelText(/cédula de identidad/i)).toBeTruthy();
    expect(screen.queryByText(MUESTRA_CONFIRMAR)).toBeNull();
    expect(screen.queryByText("Prof. Luis Rojas")).toBeNull();
  });

  it("error de la RPC (p. ej. permiso o función ausente): cae al formulario en vez de mostrar datos sin validar", async () => {
    guardar(); rpcValidar({ data: null, error: { message: "permission denied" } });
    await abrir();
    expect(await screen.findByLabelText(/cédula de identidad/i)).toBeTruthy();
    expect(screen.queryByText("Prof. Luis Rojas")).toBeNull();
  });

  it.each([["null", null], ["un objeto", { vigente: true }], ["el texto \"true\"", "true"], ["el número 1", 1]])(
    "una respuesta que no es exactamente true (%s) se trata como no vigente", async (_n, data) => {
      guardar(); rpcValidar({ data, error: null });
      await abrir();
      expect(await screen.findByLabelText(/cédula de identidad/i)).toBeTruthy();
      expect(screen.queryByText("Prof. Luis Rojas")).toBeNull();
    });

  it("si la validación tarda más de 3 s (red mala), usa los datos guardados para no dejar al docente esperando", async () => {
    guardar(); rpcValidar(() => new Promise(() => {}));            // la RPC nunca responde
    vi.useFakeTimers();                                           // la validación arranca al montar: el temporizador de 3 s nace ahí
    window.history.pushState({}, "", "/scan?token=qr-token-x");
    render(<DocenteScan />);
    expect(screen.getByText(/cargando/i)).toBeTruthy();           // mientras tanto, pantalla de carga
    await act(async () => { await vi.advanceTimersByTimeAsync(3200); });
    vi.useRealTimers();
    fireEvent.click(await screen.findByRole("button", { name: /marcar entrada/i }));
    expect(await screen.findByText(MUESTRA_CONFIRMAR)).toBeTruthy();
    expect(screen.getByText("Prof. Luis Rojas")).toBeTruthy();
  });

  it("sin conexión no llama a la RPC y muestra los datos guardados", async () => {
    guardar(); rpcValidar({ data: true, error: null });
    navigator.onLine = false;
    await abrir();
    expect(await screen.findByText(MUESTRA_CONFIRMAR)).toBeTruthy();
    expect(supabase.rpc).not.toHaveBeenCalledWith("validar_token_qr", expect.anything());
  });

  it("sin datos guardados no valida nada: va directo al formulario", async () => {
    rpcValidar({ data: true, error: null });
    await abrir();
    expect(await screen.findByLabelText(/cédula de identidad/i)).toBeTruthy();
    await waitFor(() => expect(supabase.rpc).not.toHaveBeenCalledWith("validar_token_qr", expect.anything()));
  });
});
