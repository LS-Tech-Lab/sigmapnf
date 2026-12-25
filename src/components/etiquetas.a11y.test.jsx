// @vitest-environment jsdom
// Nombres accesibles de controles (UX-73): ningún campo depende solo de su placeholder.
import React from "react";
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import { readFileSync } from "node:fs";
import * as espree from "espree";
import { resolve } from "node:path";
import HistorialLista from "./historial/HistorialLista";
import ModalTrimestre from "./historial/ModalTrimestre";

afterEach(() => cleanup());

describe("controles con nombre accesible (render)", () => {
  it("la búsqueda del historial se anuncia como «Buscar trimestre»", () => {
    render(<HistorialLista busqueda="" setBusqueda={vi.fn()} loading={false} filtrados={[]} expandido={null} setExpandido={vi.fn()}
      detalles={{}} loadingDet={false} lapsoActivo="2-2026" cargarDetalle={vi.fn()} onCambiarLapso={vi.fn()} onEditarFechas={vi.fn()} modoConsulta={false} />);
    expect(screen.getByRole("textbox", { name: "Buscar trimestre" })).toBeTruthy();
  });

  it("el modal de trimestre asocia cada etiqueta con su campo y la ayuda del código", () => {
    render(<ModalTrimestre modo="crear" lapsoSugerido="3-2026" trimestre={null} onConfirm={vi.fn()} onCancel={vi.fn()} loading={false} />);
    expect(screen.getByLabelText(/Código del trimestre/)).toBeTruthy();
    expect(screen.getByLabelText(/Fecha de inicio/)).toBeTruthy();
    expect(screen.getByLabelText(/Fecha estimada de culminación/)).toBeTruthy();
    expect(screen.getByLabelText(/Observaciones/)).toBeTruthy();
    expect(screen.getByLabelText(/Código del trimestre/).getAttribute("aria-describedby")).toBe("mt-codigo-ayuda");
    expect(document.getElementById("mt-codigo-ayuda").textContent).toMatch(/Formato/);
  });
});

// Guarda estática: estos archivos tienen controles cuyo único texto visible no es un <label> envolvente.
// Si alguien añade otro sin nombre accesible, este test lo señala (el render completo de cada pantalla
// exige demasiado montaje para lo que aporta). Analiza el JSX con espree (el parser de eslint): una regex se
// corta en el primer `>` y en JSX hay muchos (`=>`, `a > 0`).
describe("guarda estática de etiquetas", () => {
  const leer = (rel) => readFileSync(resolve(process.cwd(), "src", rel), "utf8");
  const CONTROLES = new Set(["input", "select", "textarea"]);

  const analizar = (src) => {
    const ast = espree.parse(src, { ecmaVersion: "latest", sourceType: "module", ecmaFeatures: { jsx: true }, range: true, loc: true });
    const abiertos = [];
    (function recorrer(n) {
      if (!n || typeof n.type !== "string") return;
      if (n.type === "JSXOpeningElement") abiertos.push(n);
      for (const k of Object.keys(n)) {
        const v = n[k];
        if (Array.isArray(v)) v.forEach(recorrer); else if (v && typeof v === "object") recorrer(v);
      }
    })(ast);
    const attrs = (el) => Object.fromEntries(el.attributes.filter(a => a.type === "JSXAttribute").map(a => [a.name.name, a.value ? src.slice(a.value.range[0], a.value.range[1]).replace(/^\{|\}$/g, "").replace(/^["'`]|["'`]$/g, "") : true]));
    return {
      controles: abiertos.filter(e => CONTROLES.has(e.name.name)).map(e => ({ tag: e.name.name, attrs: attrs(e), linea: e.loc.start.line })),
      etiquetas: abiertos.filter(e => e.name.name === "label").map(e => attrs(e)),
      botones: abiertos.filter(e => e.name.name === "button").map(e => ({ attrs: attrs(e), linea: e.loc.start.line })),
    };
  };

  it.each(["components/logs/TabAuditoria.jsx", "components/logs/TabSesiones.jsx", "components/historial/HistorialLista.jsx"])(
    "%s: todo input/select tiene aria-label", (rel) => {
      const { controles } = analizar(leer(rel));
      expect(controles.length).toBeGreaterThan(0);
      expect(controles.filter(c => !c.attrs["aria-label"] && !c.attrs["aria-labelledby"]).map(c => `${c.tag} (línea ${c.linea})`)).toEqual([]);
    });

  it.each(["components/historial/ComparadorPanel.jsx", "components/historial/ModalTrimestre.jsx"])(
    "%s: todo campo tiene id y una etiqueta con htmlFor que lo apunta", (rel) => {
      const { controles, etiquetas } = analizar(leer(rel));
      const para = new Set(etiquetas.map(e => e.htmlFor).filter(Boolean));
      expect(controles.length).toBeGreaterThan(0);
      for (const c of controles) {
        expect(c.attrs.id, `${c.tag} sin id (línea ${c.linea})`).toBeTruthy();
        expect(para.has(c.attrs.id), `ninguna <label htmlFor> apunta a ${c.attrs.id}`).toBe(true);
      }
    });

  it("el botón de volver al trimestre activo (solo icono) tiene nombre accesible", () => {
    const { botones } = analizar(leer("app/HorariosSidebar.jsx"));
    const reset = botones.find(b => b.attrs.className === "hl-lapso-reset-btn");
    expect(reset).toBeTruthy();
    expect(reset.attrs["aria-label"]).toBe("Volver al trimestre activo");
  });
});
