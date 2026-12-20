// api.js — cédula del personal administrativo, activar/desactivar y novedades con ámbito.
import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("../../../lib/supabase", () => ({ supabase: { from: vi.fn() } }));
import { supabase } from "../../../lib/supabase";
import { guardarPersonalAdmin, setActivoPersonalAdmin, crearNovedad, listarPersonasParaNovedades } from "./api";

// Cadena tipo query-builder: cualquier método devuelve la misma cadena y, al esperarla, entrega { data, error }.
const cadena = (data, error = null) => {
  const c = new Proxy({}, { get: (_, k) => (k === "then" ? (res) => res({ data, error }) : () => c) });
  return c;
};
const escritor = ({ error = null } = {}) => {
  const eq = vi.fn().mockResolvedValue({ error });
  return { insert: vi.fn().mockResolvedValue({ error }), update: vi.fn(() => ({ eq })), eq };
};

const PERSONA = { sede: "cabimas", nombre: " Ana Admin ", cargo: "", condicion: "", programa: "" };

beforeEach(() => { vi.clearAllMocks(); });

describe("guardarPersonalAdmin — cédula en formato canónico (solo dígitos)", () => {
  it.each([["E-12.345.678", "12345678"], ["V-5174134", "5174134"], [" 30738978 ", "30738978"]])(
    "guarda %s como %s", async (entrada, esperado) => {
      const w = escritor(); supabase.from.mockReturnValue(w);
      await guardarPersonalAdmin({ ...PERSONA, cedula: entrada });
      expect(w.insert).toHaveBeenCalledWith(expect.objectContaining({ cedula: esperado, sede_id: "cabimas", nombre: "Ana Admin", cargo: "ASISTENTE ADMINISTRATIVO", condicion: null }));
    });

  it("al editar (con id) también normaliza", async () => {
    const w = escritor(); supabase.from.mockReturnValue(w);
    await guardarPersonalAdmin({ ...PERSONA, id: 7, cedula: "V-24.736.703" });
    expect(w.update).toHaveBeenCalledWith(expect.objectContaining({ cedula: "24736703" }));
    expect(w.eq).toHaveBeenCalledWith("id", 7);
  });

  it.each(["V-123", "ABC", "1234567890", ""])("rechaza «%s» sin tocar la base", async (entrada) => {
    await expect(guardarPersonalAdmin({ ...PERSONA, cedula: entrada })).rejects.toMatchObject({ esRRHH: true, codigo: "CEDULA_INVALIDA", message: expect.stringMatching(/entre 6 y 9 dígitos/) });
    expect(supabase.from).not.toHaveBeenCalled();
  });

  it("cédula repetida en la sede (23505) → mensaje claro", async () => {
    supabase.from.mockReturnValue(escritor({ error: { code: "23505" } }));
    await expect(guardarPersonalAdmin({ ...PERSONA, cedula: "30738978" })).rejects.toMatchObject({ codigo: "DUPLICADO", message: expect.stringMatching(/Ya hay una persona/) });
  });
});

describe("setActivoPersonalAdmin", () => {
  it("actualiza solo `activo` (nada de cédula ni nombre)", async () => {
    const w = escritor(); supabase.from.mockReturnValue(w);
    await setActivoPersonalAdmin({ id: 3, activo: false });
    expect(supabase.from).toHaveBeenCalledWith("personal_admin");
    expect(w.update).toHaveBeenCalledWith({ activo: false });
    expect(w.eq).toHaveBeenCalledWith("id", 3);
  });
});

describe("crearNovedad — ámbito", () => {
  const base = { sede: "cabimas", cedula: "30738978", desde: "2026-12-01", hasta: "2026-12-05", codigo: "20", nota: " reposo " };

  it("por defecto aplica a TODOS los reportes", async () => {
    const w = escritor(); supabase.from.mockReturnValue(w);
    await crearNovedad(base);
    expect(w.insert).toHaveBeenCalledWith({ sede_id: "cabimas", cedula: "30738978", fecha_desde: "2026-12-01", fecha_hasta: "2026-12-05", codigo: "20", nota: "reposo", ambito: "TODOS" });
  });
  it("respeta un ámbito válido", async () => {
    const w = escritor(); supabase.from.mockReturnValue(w);
    await crearNovedad({ ...base, ambito: "ADMINISTRATIVO" });
    expect(w.insert).toHaveBeenCalledWith(expect.objectContaining({ ambito: "ADMINISTRATIVO" }));
  });
  it("rechaza un ámbito desconocido sin llamar a la base", async () => {
    await expect(crearNovedad({ ...base, ambito: "OTRO" })).rejects.toMatchObject({ codigo: "AMBITO_INVALIDO" });
    expect(supabase.from).not.toHaveBeenCalled();
  });
});

describe("listarPersonasParaNovedades", () => {
  it("une docentes y administrativos; quien tiene ambos roles sale UNA vez", async () => {
    supabase.from.mockImplementation((tabla) => cadena(tabla === "docentes"
      ? [{ cedula: "18341588", nombre_display: "SOLORZANO, LUIS", nombre_raw: "X" }, { cedula: "11111111", nombre_display: "ZAMORA, ZOE", nombre_raw: "X" }]
      : [{ id: 1, cedula: "18341588", nombre: "Luis Solorzano", activo: true }, { id: 2, cedula: "30738978", nombre: "Alexny Medina", activo: true }, { id: 3, cedula: "22222222", nombre: "Beto Inactivo", activo: false }]));
    const r = await listarPersonasParaNovedades("cabimas");
    expect(r.map(p => p.cedula)).toEqual(["30738978", "22222222", "18341588", "11111111"]);   // orden alfabético por nombre
    expect(r.find(p => p.cedula === "18341588")).toMatchObject({ nombre: "SOLORZANO, LUIS", roles: ["DOCENTE", "ADMINISTRATIVO"], activo: true });
    expect(r.find(p => p.cedula === "30738978")).toMatchObject({ roles: ["ADMINISTRATIVO"], activo: true });
    expect(r.find(p => p.cedula === "22222222")).toMatchObject({ roles: ["ADMINISTRATIVO"], activo: false });
    expect(r.find(p => p.cedula === "11111111").roles).toEqual(["DOCENTE"]);
  });

  it("reconoce el doble rol aunque la cédula esté escrita distinto (V-…)", async () => {
    supabase.from.mockImplementation((tabla) => cadena(tabla === "docentes"
      ? [{ cedula: "18341588", nombre_display: "SOLORZANO, LUIS", nombre_raw: "X" }]
      : [{ id: 1, cedula: "V-18341588", nombre: "Luis Solorzano", activo: true }]));
    const r = await listarPersonasParaNovedades("cabimas");
    expect(r).toHaveLength(1);
    expect(r[0].roles).toEqual(["DOCENTE", "ADMINISTRATIVO"]);
  });
});

describe("listarAlertasDispositivo", () => {
  it("llama a la RPC con el rango completo del mes y devuelve las filas", async () => {
    supabase.rpc = vi.fn().mockResolvedValue({ data: [{ id: "x" }], error: null });
    const { listarAlertasDispositivo } = await import("./api");
    const r = await listarAlertasDispositivo({ sede: "cabimas", anio: 2026, mes: 2 });
    expect(supabase.rpc).toHaveBeenCalledWith("rrhh_alertas_dispositivo", { p_sede: "cabimas", p_desde: "2026-02-01", p_hasta: "2026-02-28" });
    expect(r).toEqual([{ id: "x" }]);
  });

  it("sin datos devuelve lista vacía y ante un error de la base lo propaga", async () => {
    const { listarAlertasDispositivo } = await import("./api");
    supabase.rpc = vi.fn().mockResolvedValue({ data: null, error: null });
    expect(await listarAlertasDispositivo({ sede: "cabimas", anio: 2026, mes: 11 })).toEqual([]);
    const err = { message: "No tienes permiso" };
    supabase.rpc = vi.fn().mockResolvedValue({ data: null, error: err });
    await expect(listarAlertasDispositivo({ sede: "cabimas", anio: 2026, mes: 11 })).rejects.toBe(err);
  });
});
