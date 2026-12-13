// Huella SHA-256 del contenido del reporte (cédula | fecha | código).
// Va impresa en el pie de cada hoja RESUMEN y en la hoja VERIFICACION, y se
// guarda en BD al autorizar. Sirve para comprobar, con el papel o el Excel
// en la mano, que lo que llegó a Recursos Humanos es exactamente lo que el
// sistema autorizó ("una vez consignadas las asistencias, no podrán ser
// modificadas").
//
// Solo depende de Web Crypto (`crypto.subtle`), disponible en navegadores
// modernos y en Node ≥ 19 (Vercel Functions).

export function lineasCanonicas(filas, dias) {
  const out = [];
  for (const f of filas) {
    for (const d of dias) out.push(`${f.cedula}|${d.fecha}|${f.celdas[d.fecha]?.codigo ?? ""}`);
  }
  return out.sort();
}

export async function huellaReporte(filas, dias) {
  const bytes = new TextEncoder().encode(lineasCanonicas(filas, dias).join("\n"));
  const digest = await globalThis.crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest)).map(b => b.toString(16).padStart(2, "0")).join("");
}

/** Versión corta para el pie de página (8 hex, agrupados). */
export const huellaCorta = (h) => (h ? `${h.slice(0, 4)}-${h.slice(4, 8)}`.toUpperCase() : "—");
