// Normalización de cédulas SOLO para comparar (docentes ↔ registros QR ↔ novedades).
// Lo que se guarda y se imprime sigue siendo la cédula original del docente.
//   "V-12.345.678" · "v12345678" · " 12345678 " → "12345678"
//   "E-81234567" → "E81234567"  (extranjeros conservan su letra)

export function claveCedula(c) {
  if (c === null || c === undefined) return "";
  const s = String(c).toUpperCase().replace(/[^0-9A-Z]/g, "");
  return s.replace(/^V(?=\d)/, "");
}

/** Clave interna de un docente sin cédula (la genera el servidor; ver 0106). */
export const PREFIJO_SIN_CI = "SIN-CI-";
export const esSinCedula = (c) => typeof c === "string" && c.startsWith(PREFIJO_SIN_CI);
