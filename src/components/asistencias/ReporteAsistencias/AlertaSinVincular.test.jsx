// @vitest-environment jsdom
// AlertaSinVincular — cédulas que marcaron asistencia y no son de nadie conocido.
// RRHH-3: el personal administrativo cuenta como "conocido" (lo resuelve el servidor).

import React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, waitFor, cleanup } from "@testing-library/react";

vi.mock("../../../lib/supabase", () => ({ supabase: { rpc: vi.fn(), from: vi.fn() } }));
import { supabase } from "../../../lib/supabase";
import AlertaSinVincular from "./AlertaSinVincular";

// from("docentes").select().in().eq() es "esperable" (thenable) como el cliente real
function consultaDocentes(filas) {
  const q = { select: vi.fn(() => q), in: vi.fn(() => q), eq: vi.fn(() => q), then: (res) => res({ data: filas }) };
  supabase.from.mockReturnValue(q);
  return q;
}
const cedulas = (...c) => new Set(c);

beforeEach(() => vi.clearAllMocks());
afterEach(() => cleanup());

describe("AlertaSinVincular", () => {
  it("pregunta al servidor por sede y muestra SOLO las cédulas que devuelve", async () => {
    supabase.rpc.mockResolvedValue({ data: ["99999999"], error: null });
    render(<AlertaSinVincular cedulasPresentes={cedulas("11111111", "22222222", "99999999")} loading={false} sedeActiva="cabimas" />);
    expect(await screen.findByText("99999999")).toBeTruthy();
    expect(screen.queryByText("22222222")).toBeNull();            // p. ej. personal administrativo: no es una falsa alarma
    expect(supabase.rpc).toHaveBeenCalledWith("cedulas_sin_vincular", { p_sede: "cabimas", p_cedulas: ["11111111", "22222222", "99999999"] });
    expect(supabase.from).not.toHaveBeenCalled();
    expect(screen.getByText(/1 cédula sin vincular/)).toBeTruthy();
  });

  it("indica dónde registrar a un administrativo y menciona el error de tecleo", async () => {
    supabase.rpc.mockResolvedValue({ data: ["99999999", "88888888"], error: null });
    render(<AlertaSinVincular cedulasPresentes={cedulas("99999999", "88888888")} loading={false} sedeActiva="cabimas" />);
    expect(await screen.findByText(/2 cédulas sin vincular/)).toBeTruthy();
    expect(screen.getByText(/Personal administrativo/)).toBeTruthy();
    expect(screen.getByText(/error de tecleo/)).toBeTruthy();
  });

  it("si todas las cédulas son conocidas no muestra nada", async () => {
    supabase.rpc.mockResolvedValue({ data: [], error: null });
    const { container } = render(<AlertaSinVincular cedulasPresentes={cedulas("11111111")} loading={false} sedeActiva="cabimas" />);
    await waitFor(() => expect(supabase.rpc).toHaveBeenCalled());
    expect(container.textContent).toBe("");
  });

  it("si la función del servidor falla, usa el comportamiento anterior (solo docentes de la sede)", async () => {
    supabase.rpc.mockResolvedValue({ data: null, error: { message: "boom" } });
    const q = consultaDocentes([{ cedula: "11111111" }]);
    render(<AlertaSinVincular cedulasPresentes={cedulas("11111111", "77777777")} loading={false} sedeActiva="cabimas" />);
    expect(await screen.findByText("77777777")).toBeTruthy();
    expect(screen.queryByText("11111111")).toBeNull();
    expect(q.eq).toHaveBeenCalledWith("sede_id", "cabimas");
  });

  it("sin sede activa no llama a la función y consulta docentes sin filtro de sede", async () => {
    const q = consultaDocentes([]);
    render(<AlertaSinVincular cedulasPresentes={cedulas("55555555")} loading={false} sedeActiva={null} />);
    expect(await screen.findByText("55555555")).toBeTruthy();
    expect(supabase.rpc).not.toHaveBeenCalled();
    expect(q.eq).not.toHaveBeenCalled();
  });

  it("mientras carga o sin cédulas presentes no consulta nada ni muestra nada", () => {
    const a = render(<AlertaSinVincular cedulasPresentes={cedulas("1")} loading={true} sedeActiva="cabimas" />);
    expect(a.container.textContent).toBe("");
    a.unmount();
    const b = render(<AlertaSinVincular cedulasPresentes={new Set()} loading={false} sedeActiva="cabimas" />);
    expect(b.container.textContent).toBe("");
    expect(supabase.rpc).not.toHaveBeenCalled();
    expect(supabase.from).not.toHaveBeenCalled();
  });
});
