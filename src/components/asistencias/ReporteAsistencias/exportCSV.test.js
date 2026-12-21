// @vitest-environment jsdom
// exportCSV — el nombre «ingresado por docente» viene del QR público: no puede ejecutarse como fórmula.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

vi.mock("../../../lib/supabase", () => ({
  supabase: { from: () => ({ select: () => ({ in: () => ({ eq: () => Promise.resolve({ data: [{ cedula: "111", nombre_display: "PÉREZ, ANA" }] }) }) }) }) },
}));
vi.mock("./helpers", () => ({ rangoFechas: () => ["2026-11-02", "2026-11-03"] }));
import { exportarCSV, exportarCSVRango } from "./exportCSV";

let blobs;
beforeEach(() => {
  blobs = [];
  globalThis.URL.createObjectURL = vi.fn((b) => { blobs.push(b); return "blob:x"; });
  globalThis.URL.revokeObjectURL = vi.fn();
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

const leer = (blob) => new Promise((ok) => { const r = new FileReader(); r.onload = () => ok(r.result); r.readAsText(blob); });

describe("exportCSV", () => {
  it("exportarCSV: un nombre que empieza por = + - @ sale neutralizado y lo demás no cambia", async () => {
    await exportarCSV([
      { cedula: "111", nombre: "=HYPERLINK(\"http://evil\",\"x\")", estado: "completo", horaEntrada: null, horaSalida: null, programa: "PNF Informática" },
      { cedula: "222", nombre: "@malo", estado: "solo_entrada", horaEntrada: null, horaSalida: null, programa: null },
    ], "2026-11-02", "MATUTINO", "cabimas");
    const csv = await leer(blobs[0]);
    expect(csv).toContain(`"'=HYPERLINK(""http://evil"",""x"")"`);
    expect(csv).toContain(`"'@malo"`);
    expect(csv).not.toMatch(/(^|,)"[=+\-@]/m);
    expect(csv).toContain('"PÉREZ, ANA"');
    expect(csv).toContain('"PNF Informática"');
  });

  it("exportarCSVRango: lo mismo en el reporte por rango", async () => {
    await exportarCSVRango([{ cedula: "111", nombre: "+1+1", diasAsistidos: 1, horasEstimadas: 2, programas: [] }], "2026-11-02", "2026-11-03", "MATUTINO");
    const csv = await leer(blobs[0]);
    expect(csv).toContain(`"'+1+1"`);
    expect(csv).toContain('"50%"');
    expect(csv).not.toMatch(/(^|,)"[=+\-@]/m);
  });
});
