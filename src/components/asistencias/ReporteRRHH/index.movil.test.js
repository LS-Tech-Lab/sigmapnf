// Contrato del CSS móvil del reporte RRHH (UX-74). jsdom no calcula layout, así que se verifica el propio CSS.
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const css = readFileSync(resolve(process.cwd(), "src/components/asistencias/ReporteRRHH/index.css"), "utf8");
const bloqueMovil = (() => {
  const i = css.indexOf("@media (max-width: 640px)");
  if (i < 0) return "";
  let nivel = 0, j = css.indexOf("{", i);
  for (let k = j; k < css.length; k++) { if (css[k] === "{") nivel++; if (css[k] === "}") { nivel--; if (nivel === 0) return css.slice(j + 1, k); } }
  return "";
})();
const regla = (sel) => (bloqueMovil.match(new RegExp(`(?:^|\\n)\\s*${sel.replace(/[.>*]/g, "\\$&")}\\s*\\{([^}]*)\\}`)) || [])[1] || "";

describe("ReporteRRHH — adaptación a teléfono (UX-74)", () => {
  it("existe un bloque @media (max-width: 640px)", () => { expect(bloqueMovil.length).toBeGreaterThan(100); });

  it("la columna fija de nombres baja de 200 px y los nombres hacen salto de línea", () => {
    const r = regla(".rr-sticky, .rr-hnombre");
    expect(r).toMatch(/min-width:\s*112px/);
    expect(r).toMatch(/max-width:\s*112px/);
    expect(r).toMatch(/white-space:\s*normal/);
    expect(css).toMatch(/\.rr-sticky\s*\{[^}]*min-width:\s*200px/);          // el escritorio no cambia
  });

  it("las celdas de la matriz alcanzan al menos 32 px para el dedo", () => {
    expect(regla(".rr-cel")).toMatch(/min-width:\s*32px;\s*height:\s*32px/);
    expect(regla(".rr-dia")).toMatch(/min-width:\s*36px/);
  });

  it("los botones del editor miden 44 px y el editor respeta el área segura inferior", () => {
    expect(regla(".rr-editor-acciones > *")).toMatch(/min-height:\s*44px/);
    expect(regla(".rr-editor")).toMatch(/safe-area-inset-bottom/);
    expect(regla(".rr-editor-campos")).toMatch(/flex-direction:\s*column/);
  });

  it("el editor sigue fijo abajo (sticky) también en móvil", () => {
    expect(css).toMatch(/\.rr-editor\s*\{[^}]*position:\s*sticky/);
    expect(regla(".rr-editor")).not.toMatch(/position:/);                      // no se rompe en el bloque móvil
  });

  it("no introduce estilos con valores fijos de color (usa las variables del tema, modo oscuro incluido)", () => {
    expect(bloqueMovil).not.toMatch(/#[0-9a-fA-F]{3,8}\b|rgb\(/);
  });
});
