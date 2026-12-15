// api/rrhh-cron.test.js — guardas de seguridad y camino feliz del cron mensual.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import handler from "./rrhh-cron.js";

const ENV0 = { ...process.env };
const req = (o = {}) => ({ method: "GET", headers: { authorization: "Bearer s3cret" }, query: { anio: "2026", mes: "11" }, ...o });
const res = () => ({ statusCode: null, body: undefined, status(c) { this.statusCode = c; return this; }, json(b) { this.body = b; return this; } });
const datosBase = { trimestres: [{ lapso: "3-2026", fecha_inicio: "2026-10-05", fecha_fin: "2026-12-18" }],
  horarios: [{ docente_id: 1, dia: "LUNES", hora: "7:00AM-9:00AM", lapso: "3-2026" }],
  docentes: [{ id: 1, cedula: "V-1", nombre: "PEREZ, ANA" }], asistencias: [{ cedula_docente: "V-1", fecha: "2026-11-02", tipo: "ENTRADA", hora_registro: "2026-11-02T11:00:00Z" }], feriados: [], novedades: [] };

function router(over = {}) {
  const h = { "/rest/v1/sedes": () => [{ id: "cabimas" }], "_rrhh_programas_con_horario": () => ["PNF Informática"], "_rrhh_programas_admin": () => [], "_rrhh_datos_base": () => datosBase,
    "_rrhh_guardar_reporte": () => ({ ok: true, reporte_id: "r1", estado: "EN_REVISION", pendientes: 4 }), ...over };
  return vi.fn(async (url, init) => { const k = Object.keys(h).find(x => url.includes(x));
    if (!k) throw new Error("fetch inesperado " + url);
    const v = h[k](init); return v instanceof Response ? v : { ok: true, status: 200, json: async () => v }; });
}

beforeEach(() => { process.env.VITE_SUPABASE_URL = "https://x.supabase.co"; process.env.SUPABASE_SERVICE_ROLE_KEY = "srk"; process.env.CRON_SECRET = "s3cret"; });
afterEach(() => { process.env = { ...ENV0 }; vi.unstubAllGlobals(); });

describe("api/rrhh-cron", () => {
  it("sin CRON_SECRET configurado se niega a correr (nunca queda abierto)", async () => {
    delete process.env.CRON_SECRET; const r = res(); await handler(req(), r); expect(r.statusCode).toBe(500);
  });
  it("secreto incorrecto o ausente → 401 y NO toca la base", async () => {
    const f = router(); vi.stubGlobal("fetch", f);
    for (const authorization of ["Bearer otro", "", "Bearer s3cre"]) { const r = res(); await handler(req({ headers: { authorization } }), r); expect(r.statusCode).toBe(401); }
    expect(f).not.toHaveBeenCalled();
  });
  it("rechaza métodos raros y meses inválidos", async () => {
    let r = res(); await handler(req({ method: "DELETE" }), r); expect(r.statusCode).toBe(405);
    r = res(); await handler(req({ query: { anio: "2026", mes: "13" } }), r); expect(r.statusCode).toBe(400);
  });
  it("camino feliz: genera el borrador y manda p_usuario null (cron), con la service key", async () => {
    const f = router(); vi.stubGlobal("fetch", f); const r = res(); await handler(req(), r);
    expect(r.statusCode).toBe(200);
    expect(r.body.generados).toEqual([{ reporte: "cabimas / PNF Informática", estado: "EN_REVISION", pendientes: 4 }]);
    const call = f.mock.calls.find(c => c[0].includes("_rrhh_guardar_reporte"));
    const body = JSON.parse(call[1].body);
    expect(body.p_usuario).toBeNull();
    expect(body.p_payload.advertencias).toMatchObject({ sinCedula: [], scansHuerfanos: [] });   // avisos viajan con el reporte
    expect(body.p_payload.advertencias.diasSinRegistros.length).toBeGreaterThan(0);          // sin escaneos → días sin registros
    expect(body.p_payload).toMatchObject({ sede_id: "cabimas", programa: "PNF Informática", anio: 2026, mes: 11, lapso: "3-2026" });
    expect(call[1].headers.Authorization).toBe("Bearer srk");
  });
  it("un mes sin ningún registro QR se omite y no se guarda nada", async () => {
    const f = router({ "_rrhh_datos_base": () => ({ ...datosBase, asistencias: [] }) });
    vi.stubGlobal("fetch", f); const r = res(); await handler(req(), r);
    expect(r.statusCode).toBe(200);
    expect(r.body.omitidos).toEqual([{ reporte: "cabimas / PNF Informática", motivo: "sin registros QR" }]);
    expect(f.mock.calls.some(c => c[0].includes("_rrhh_guardar_reporte"))).toBe(false);
  });
  it("sin registros QR pero con novedades (p. ej. vacaciones) sí genera el borrador", async () => {
    const novedades = [{ cedula: "V-1", fecha_desde: "2026-11-01", fecha_hasta: "2026-11-30", codigo: "12" }];
    vi.stubGlobal("fetch", router({ "_rrhh_datos_base": () => ({ ...datosBase, asistencias: [], novedades }) }));
    const r = res(); await handler(req(), r);
    expect(r.body.generados).toHaveLength(1);
  });
  it("un reporte ya autorizado se omite, no se pisa", async () => {
    vi.stubGlobal("fetch", router({ "_rrhh_guardar_reporte": () => ({ ok: false, codigo: "REPORTE_BLOQUEADO" }) }));
    const r = res(); await handler(req(), r);
    expect(r.statusCode).toBe(200); expect(r.body.generados).toHaveLength(0);
    expect(r.body.omitidos[0]).toMatchObject({ motivo: "REPORTE_BLOQUEADO" });
  });
  it("programa sin personal se omite; un error en un programa no tumba a los demás (207)", async () => {
    vi.stubGlobal("fetch", router({ "_rrhh_programas_con_horario": () => ["A", "B"],
      "_rrhh_datos_base": (init) => { const p = JSON.parse(init.body).p_programa; if (p === "B") return new Response("boom", { status: 500 }); return { ...datosBase, docentes: [] }; } }));
    const r = res(); await handler(req(), r);
    expect(r.statusCode).toBe(207);
    expect(r.body.omitidos[0]).toMatchObject({ reporte: "cabimas / A", motivo: "sin personal" });
    expect(r.body.errores[0].reporte).toBe("cabimas / B");
  });

  describe("personal administrativo (segundo archivo)", () => {
    const datosAdmin = { tipo: "ADMINISTRATIVO", trimestres: datosBase.trimestres,
      personal: [{ id: 7, cedula: "18341588", nombre: "LUIS", cargo: "COORD", condicion: null, programa: "PNF Informática" }],
      bloques_admin: [{ personal_id: 7, lapso: "3-2026", dia: "LUNES", bloque: "MATUTINO", hora_inicio: "07:30", hora_fin: "13:00" }],
      asistencias: [{ cedula_docente: "18341588", nombre_docente: "LUIS", fecha: "2026-11-02", tipo: "ENTRADA", hora_registro: "2026-11-02T11:25:00Z" },
                    { cedula_docente: "18341588", nombre_docente: "LUIS", fecha: "2026-11-02", tipo: "SALIDA", hora_registro: "2026-11-02T17:05:00Z" }],
      feriados: [], novedades: [], cedulas_conocidas: ["18341588"], cruce: { admin: [], clases: [] } };
    const porTipo = (init) => (JSON.parse(init.body).p_tipo === "ADMINISTRATIVO" ? datosAdmin : datosBase);

    it("genera DOS archivos por sede: docentes y administrativos, cada uno con su tipo", async () => {
      const f = router({ "_rrhh_programas_admin": () => ["PNF Informática"], "_rrhh_datos_base": porTipo });
      vi.stubGlobal("fetch", f); const r = res(); await handler(req(), r);
      expect(r.statusCode).toBe(200);
      expect(r.body.generados.map(g => g.reporte)).toEqual(["cabimas / PNF Informática", "cabimas / administrativos / PNF Informática"]);
      const tipos = f.mock.calls.filter(c => c[0].includes("_rrhh_datos_base")).map(c => JSON.parse(c[1].body).p_tipo);
      expect(tipos).toEqual(["DOCENTE", "ADMINISTRATIVO"]);
      const guardados = f.mock.calls.filter(c => c[0].includes("_rrhh_guardar_reporte")).map(c => JSON.parse(c[1].body).p_payload);
      expect(guardados.map(g => g.tipo)).toEqual(["DOCENTE", "ADMINISTRATIVO"]);
      expect(guardados[1].personal[0]).toMatchObject({ nombre: "LUIS", horario: "MATUTINO" });
    });
    it("si falla la lista de programas administrativos, los docentes se generan igual (207)", async () => {
      vi.stubGlobal("fetch", router({ "_rrhh_programas_admin": () => new Response("boom", { status: 500 }) }));
      const r = res(); await handler(req(), r);
      expect(r.statusCode).toBe(207);
      expect(r.body.generados).toHaveLength(1);
      expect(r.body.errores[0].reporte).toContain("administrativos");
    });
    it("administrativos sin ninguna persona activa → no genera nada para ese tipo", async () => {
      vi.stubGlobal("fetch", router({ "_rrhh_programas_admin": () => [] }));
      const r = res(); await handler(req(), r);
      expect(r.body.generados.map(g => g.reporte)).toEqual(["cabimas / PNF Informática"]);
    });
  });
});
