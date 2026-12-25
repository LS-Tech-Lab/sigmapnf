// El modal de usuarios muestra el mensaje según el origen del error (UX-75): verificado en el código fuente
// porque el modal necesita demasiado montaje (sesión, roles, sedes) para lo que aporta aquí.
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

describe("ModalUsuario — mensaje de error al guardar", () => {
  const src = readFileSync(resolve(process.cwd(), "src/components/usuarios/ModalUsuario.jsx"), "utf8");
  it("usa mensajeErrorFormulario y no el e.message crudo", () => {
    expect(src).toMatch(/setError\(mensajeErrorFormulario\(e, "Error al guardar\."\)\)/);
    expect(src).not.toMatch(/setError\(e\.message \|\|/);
    expect(src).toMatch(/import \{[^}]*mensajeErrorFormulario[^}]*\} from "\.\.\/\.\.\/utils\/errorMessages"/);
  });
});
