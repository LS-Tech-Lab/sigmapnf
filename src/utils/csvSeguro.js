// Celdas CSV a prueba de «inyección de fórmulas».
//
// Un CSV abierto en Excel / Calc / Sheets evalúa como fórmula cualquier celda de texto que empiece por
// = + - @ (o tabulación / retorno de carro). Varios CSV del sistema llevan texto que escribe quien escanea
// el QR —el nombre—, y el QR es público: sin esto, alguien podría dejar `=HYPERLINK(...)` o `=WEBSERVICE(...)`
// como «nombre» y ejecutarlo en el equipo de quien exporte el reporte. La defensa estándar (OWASP) es anteponer
// un apóstrofo: la hoja muestra el texto tal cual y no lo evalúa.
//
// Los números reales (typeof number) no se tocan: un -5 sigue siendo un número.

const EMPIEZA_COMO_FORMULA = /^[\t\r=+\-@]/;

/** Texto seguro de una celda, SIN comillas (para quien arma su propio formato). */
export function textoCeldaSegura(valor) {
  const texto = valor === null || valor === undefined ? "" : String(valor);
  return typeof valor !== "number" && EMPIEZA_COMO_FORMULA.test(texto) ? `'${texto}` : texto;
}

/** Celda CSV completa: entre comillas, con las comillas internas duplicadas y sin poder leerse como fórmula. */
export function celdaCSV(valor) {
  return `"${textoCeldaSegura(valor).replace(/"/g, '""')}"`;
}
