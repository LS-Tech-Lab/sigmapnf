// nameEditing.test.js — SEDE-11 (auditoría 6 ago): cobertura de que el
// fallback legacy de unificación (unifyNameLegacy, disparado cuando
// renombrar_docente/renombrar_materia no está disponible) manda
// p_sede_id a replace_nombre_en_clases. Esa RPC pasó a exigirlo en la
// migración 0068 — sin este test, un futuro cambio en nameEditing.js
// podría dejar de mandarlo sin que ningún test lo note (la RPC real solo
// falla contra una BD viva, no en este mock).

import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("../../lib/supabase", () => ({
  supabase: { from: vi.fn(), rpc: vi.fn() },
}));

import { supabase } from "../../lib/supabase";
import { createNameEditingActions } from "./nameEditing";

// Builder encadenable mínimo para supabase.from(...).select/upsert/delete/
// update/eq/ilike/neq/limit/maybeSingle — cada test ajusta la resolución
// final según lo que necesite.
function makeQueryBuilder(overrides = {}) {
  const builder = {
    select: vi.fn(() => builder),
    ilike: vi.fn(() => builder),
    neq: vi.fn(() => builder),
    eq: vi.fn(() => builder),
    limit: vi.fn(() => Promise.resolve(overrides.limitResult ?? { data: [], error: null })),
    delete: vi.fn(() => builder),
    upsert: vi.fn(() => Promise.resolve({ data: null, error: null })),
    maybeSingle: vi.fn(() => Promise.resolve(overrides.maybeSingleResult ?? { data: null, error: null })),
  };
  return builder;
}

function baseDeps(overrides = {}) {
  return {
    logAudit: vi.fn(),
    showToast: vi.fn(),
    selectedPrograma: "todos",
    setDocenteNames: vi.fn(),
    setMateriaNames: vi.fn(),
    fetchDocenteNames: vi.fn(),
    fetchMateriaNames: vi.fn(),
    fetchHorarios: vi.fn(),
    setConflictsRefreshKey: vi.fn(),
    sedeActiva: "cabimas",
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("nameEditing — unifyNameLegacy manda p_sede_id a replace_nombre_en_clases (SEDE-11)", () => {
  it("saveDocenteName: cuando renombrar_docente no existe y hay colisión de nombre_display, la RPC legacy recibe p_sede_id = sedeActiva", async () => {
    // 1º .from("docentes").select("id")... — no encuentra fila por
    // nombre_raw, así que cae al flujo legacy en vez de renombrar_docente.
    const findBuilder = makeQueryBuilder({ maybeSingleResult: { data: null, error: null } });
    // 2º .from("docentes").select("nombre_raw, nombre_display")... —
    // SÍ encuentra una colisión, dispara unifyNameLegacy.
    const collisionBuilder = makeQueryBuilder({
      limitResult: { data: [{ nombre_raw: "juan perez", nombre_display: "Juan Pérez" }], error: null },
    });
    // 3º .from("docentes").delete()... — limpia la fila huérfana.
    const deleteBuilder = makeQueryBuilder();
    deleteBuilder.eq = vi.fn(() => Promise.resolve({ error: null }));

    let call = 0;
    supabase.from.mockImplementation(() => {
      call += 1;
      if (call === 1) return findBuilder;
      if (call === 2) return collisionBuilder;
      return deleteBuilder;
    });
    supabase.rpc.mockResolvedValue({ error: null });

    const { saveDocenteName } = createNameEditingActions(baseDeps({ sedeActiva: "ciudad_ojeda" }));
    const result = await saveDocenteName("juan perez raw", "Juan Pérez");

    expect(result.success).toBe(true);
    expect(supabase.rpc).toHaveBeenCalledWith("replace_nombre_en_clases", {
      old_raw: "juan perez raw",
      new_raw: "juan perez",
      p_sede_id: "ciudad_ojeda",
    });
  });

  it("con sedeActiva null (rol con puedeVerTodasLasSedes sin sede elegida), manda p_sede_id: null en vez de omitir el parámetro", async () => {
    const findBuilder = makeQueryBuilder({ maybeSingleResult: { data: null, error: null } });
    const collisionBuilder = makeQueryBuilder({
      limitResult: { data: [{ nombre_raw: "ana ruiz", nombre_display: "Ana Ruiz" }], error: null },
    });
    const deleteBuilder = makeQueryBuilder();
    deleteBuilder.eq = vi.fn(() => Promise.resolve({ error: null }));

    let call = 0;
    supabase.from.mockImplementation(() => {
      call += 1;
      if (call === 1) return findBuilder;
      if (call === 2) return collisionBuilder;
      return deleteBuilder;
    });
    supabase.rpc.mockResolvedValue({ error: null });

    const { saveMateriaName } = createNameEditingActions(baseDeps({ sedeActiva: null }));
    await saveMateriaName("ana ruiz raw", "Ana Ruiz");

    expect(supabase.rpc).toHaveBeenCalledWith("replace_nombre_en_clases", {
      old_raw: "ana ruiz raw",
      new_raw: "ana ruiz",
      p_sede_id: null,
    });
  });
});

// FIX (cédulas que "se borran"): saveDocenteCedula hacía UPDATE sin verificar
// filas afectadas. Para docentes que solo existen en el texto del horario
// (sin fila en `docentes`) el UPDATE respondía 204 con 0 filas, la UI decía
// "Cédula vinculada." y al refrescar la cédula desaparecía.
describe("nameEditing — saveDocenteCedula verifica filas afectadas", () => {
  function updateBuilder(result) {
    const b = {
      update: vi.fn(() => b),
      eq: vi.fn(() => b),
      select: vi.fn(() => Promise.resolve(result)),
    };
    return b;
  }
  function upsertBuilder(result) {
    const b = {
      upsert: vi.fn(() => b),
      select: vi.fn(() => Promise.resolve(result)),
    };
    return b;
  }

  it("UPDATE con 0 filas: crea la fila del docente con la cédula (upsert por sede_id,nombre_raw)", async () => {
    const upd = updateBuilder({ data: [], error: null });
    const ups = upsertBuilder({ data: [{ id: 900 }], error: null });
    supabase.from.mockReturnValueOnce(upd).mockReturnValueOnce(ups);
    const deps = baseDeps();

    const { saveDocenteCedula } = createNameEditingActions(deps);
    const res = await saveDocenteCedula("LIZ ARAUJO", " v-12.345.678 ");

    // Formato canónico: solo dígitos (sin prefijo, guion, puntos ni espacios).
    expect(res).toEqual({ success: true, cedulaLimpia: "12345678" });
    expect(ups.upsert).toHaveBeenCalledWith(
      { nombre_raw: "LIZ ARAUJO", nombre_display: "LIZ ARAUJO", cedula: "12345678", sede_id: "cabimas" },
      { onConflict: "sede_id,nombre_raw" }
    );
    expect(deps.showToast).toHaveBeenCalledWith("Cédula vinculada.", "success");
  });

  it("UPDATE con 1 fila: no crea nada extra", async () => {
    const upd = updateBuilder({ data: [{ id: 5 }], error: null });
    supabase.from.mockReturnValueOnce(upd);

    const { saveDocenteCedula } = createNameEditingActions(baseDeps());
    const res = await saveDocenteCedula("JUAN CASTRO", "V7964835");
    // (se guarda "7964835"; ver el test de normalización más abajo)

    expect(res.success).toBe(true);
    expect(supabase.from).toHaveBeenCalledTimes(1);
  });

  it("UPDATE y upsert sin filas (RLS/permisos): devuelve error y NO muestra éxito", async () => {
    const upd = updateBuilder({ data: [], error: null });
    const ups = upsertBuilder({ data: [], error: null });
    supabase.from.mockReturnValueOnce(upd).mockReturnValueOnce(ups);
    const deps = baseDeps();

    const { saveDocenteCedula } = createNameEditingActions(deps);
    const res = await saveDocenteCedula("SANDRA LOPEZ", "V1111111");

    expect(res.success).toBe(false);
    expect(deps.showToast).not.toHaveBeenCalledWith("Cédula vinculada.", "success");
    expect(deps.showToast).toHaveBeenCalledWith(expect.stringContaining("No se pudo guardar"), "error");
  });

  it("guarda solo dígitos en la BD aunque se escriba con prefijo", async () => {
    const upd = updateBuilder({ data: [{ id: 5 }], error: null });
    supabase.from.mockReturnValueOnce(upd);

    const { saveDocenteCedula } = createNameEditingActions(baseDeps());
    const res = await saveDocenteCedula("JUAN CASTRO", "V-7964835");

    expect(res).toEqual({ success: true, cedulaLimpia: "7964835" });
    expect(upd.update).toHaveBeenCalledWith({ cedula: "7964835" });
  });

  it.each(["V-123", "ABC", "1234567890", "V-12 34"])(
    "cédula sin formato válido (%s): no toca la BD y avisa del error",
    async (entrada) => {
      const deps = baseDeps();
      supabase.from.mockClear();

      const { saveDocenteCedula } = createNameEditingActions(deps);
      const res = await saveDocenteCedula("JUAN CASTRO", entrada);

      expect(res).toEqual({ success: false });
      expect(supabase.from).not.toHaveBeenCalled();
      expect(deps.showToast).toHaveBeenCalledWith(expect.stringContaining("entre 6 y 9 dígitos"), "error");
    }
  );

  it("campo vacío desvincula la cédula (guarda NULL)", async () => {
    const upd = updateBuilder({ data: [{ id: 5 }], error: null });
    supabase.from.mockReturnValueOnce(upd);
    const deps = baseDeps();

    const { saveDocenteCedula } = createNameEditingActions(deps);
    const res = await saveDocenteCedula("JUAN CASTRO", "   ");

    expect(res).toEqual({ success: true, cedulaLimpia: "" });
    expect(upd.update).toHaveBeenCalledWith({ cedula: null });
    expect(deps.showToast).toHaveBeenCalledWith("Cédula desvinculada.", "success");
  });

  it("cédula duplicada (23505) sigue mostrando el mensaje específico", async () => {
    const upd = updateBuilder({ data: null, error: { code: "23505", message: "dup" } });
    supabase.from.mockReturnValueOnce(upd);
    const deps = baseDeps();

    const { saveDocenteCedula } = createNameEditingActions(deps);
    const res = await saveDocenteCedula("ANA FLORIDO", "V2222222");

    expect(res.success).toBe(false);
    expect(deps.showToast).toHaveBeenCalledWith("Esa cédula ya está vinculada a otro docente.", "error");
  });
});

// Cargo y condición del docente (columnas de 0105, las pide el formato de RRHH).
describe("nameEditing — saveDocentePerfil", () => {
  function updateBuilder(result) {
    const b = {
      update: vi.fn(() => b),
      eq: vi.fn(() => b),
      select: vi.fn(() => Promise.resolve(result)),
    };
    return b;
  }
  function upsertBuilder(result) {
    const b = { upsert: vi.fn(() => b), select: vi.fn(() => Promise.resolve(result)) };
    return b;
  }

  it("normaliza (mayúsculas, espacios) y actualiza solo la sede activa", async () => {
    const upd = updateBuilder({ data: [{ id: 5 }], error: null });
    supabase.from.mockReturnValueOnce(upd);
    const deps = baseDeps();

    const { saveDocentePerfil } = createNameEditingActions(deps);
    const res = await saveDocentePerfil("JUAN CASTRO", { cargo: "  profesor   agregado ", condicion: "contratado" });

    expect(res).toEqual({ success: true, cargoLimpio: "PROFESOR AGREGADO", condicionLimpia: "CONTRATADO" });
    expect(upd.update).toHaveBeenCalledWith({ cargo: "PROFESOR AGREGADO", condicion: "CONTRATADO" });
    expect(upd.eq).toHaveBeenCalledWith("nombre_raw", "JUAN CASTRO");
    expect(upd.eq).toHaveBeenCalledWith("sede_id", "cabimas");
    expect(deps.logAudit).toHaveBeenCalledWith(expect.objectContaining({ accion: "EDITAR_DOCENTE", entidad: "docentes" }));
  });

  it("vacíos se guardan como NULL (sin definir)", async () => {
    const upd = updateBuilder({ data: [{ id: 5 }], error: null });
    supabase.from.mockReturnValueOnce(upd);

    const { saveDocentePerfil } = createNameEditingActions(baseDeps());
    const res = await saveDocentePerfil("JUAN CASTRO", { cargo: " ", condicion: "" });

    expect(res.success).toBe(true);
    expect(upd.update).toHaveBeenCalledWith({ cargo: null, condicion: null });
  });

  it("condición fuera de ORDINARIO/CONTRATADO: error y no toca la BD", async () => {
    const deps = baseDeps();
    const { saveDocentePerfil } = createNameEditingActions(deps);
    const res = await saveDocentePerfil("JUAN CASTRO", { cargo: "", condicion: "JUBILADO" });

    expect(res.success).toBe(false);
    expect(supabase.from).not.toHaveBeenCalled();
    expect(deps.showToast).toHaveBeenCalledWith(expect.stringContaining("Condición no válida"), "error");
  });

  it("UPDATE con 0 filas: crea la fila del docente con cargo y condición", async () => {
    const upd = updateBuilder({ data: [], error: null });
    const ups = upsertBuilder({ data: [{ id: 900 }], error: null });
    supabase.from.mockReturnValueOnce(upd).mockReturnValueOnce(ups);

    const { saveDocentePerfil } = createNameEditingActions(baseDeps());
    const res = await saveDocentePerfil("LIZ ARAUJO", { cargo: "docente", condicion: "ordinario" });

    expect(res.success).toBe(true);
    expect(ups.upsert).toHaveBeenCalledWith(
      { nombre_raw: "LIZ ARAUJO", nombre_display: "LIZ ARAUJO", cargo: "DOCENTE", condicion: "ORDINARIO", sede_id: "cabimas" },
      { onConflict: "sede_id,nombre_raw" }
    );
  });

  it("UPDATE y upsert sin filas (RLS): devuelve error y NO muestra éxito", async () => {
    const upd = updateBuilder({ data: [], error: null });
    const ups = upsertBuilder({ data: [], error: null });
    supabase.from.mockReturnValueOnce(upd).mockReturnValueOnce(ups);
    const deps = baseDeps();

    const { saveDocentePerfil } = createNameEditingActions(deps);
    const res = await saveDocentePerfil("SANDRA LOPEZ", { cargo: "X", condicion: "" });

    expect(res.success).toBe(false);
    expect(deps.showToast).not.toHaveBeenCalledWith("Datos del docente actualizados.", "success");
  });

  it("violación del CHECK de la BD (23514) muestra el mensaje específico", async () => {
    const upd = updateBuilder({ data: null, error: { code: "23514", message: "check" } });
    supabase.from.mockReturnValueOnce(upd);
    const deps = baseDeps();

    const { saveDocentePerfil } = createNameEditingActions(deps);
    const res = await saveDocentePerfil("ANA FLORIDO", { cargo: "", condicion: "ORDINARIO" });

    expect(res.success).toBe(false);
    expect(deps.showToast).toHaveBeenCalledWith(expect.stringContaining("Condición no válida"), "error");
  });
});
