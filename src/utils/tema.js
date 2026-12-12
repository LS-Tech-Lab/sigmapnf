// ── Tema claro / oscuro ───────────────────────────────────────────────────────
// La preferencia la elige la persona en el menú de usuario ("Apariencia"):
//   "claro"  → por defecto (la interfaz original; el oscuro nunca se impone)
//   "oscuro" → siempre oscuro
//   "auto"   → sigue la configuración del dispositivo (prefers-color-scheme)
// Se guarda en localStorage y se aplica como <html data-theme="light|dark">. El mismo criterio vive
// en public/theme-init.js, que lo aplica ANTES del primer pintado (sin destello al recargar); la
// política de seguridad no permite scripts en línea, por eso es un archivo aparte.
export const CLAVE_TEMA = "sigma-tema";
export const PREFERENCIAS = ["claro", "oscuro", "auto"];
export const PREFERENCIA_POR_DEFECTO = "claro";
export const COLOR_BARRA_OSCURO = "#0b1220";

export function normalizarPreferencia(valor) {
  return PREFERENCIAS.includes(valor) ? valor : PREFERENCIA_POR_DEFECTO;
}

/** "light" | "dark" según la preferencia y, si es "auto", la configuración del dispositivo. */
export function resolverTema(preferencia, sistemaOscuro) {
  const p = normalizarPreferencia(preferencia);
  if (p === "auto") return sistemaOscuro ? "dark" : "light";
  return p === "oscuro" ? "dark" : "light";
}

export function leerPreferencia(storage) {
  try {
    const s = storage ?? globalThis.localStorage;
    return normalizarPreferencia(s?.getItem(CLAVE_TEMA));
  } catch {
    return PREFERENCIA_POR_DEFECTO; // almacenamiento bloqueado (modo privado, políticas del navegador)
  }
}

export function guardarPreferencia(preferencia, storage) {
  try {
    (storage ?? globalThis.localStorage)?.setItem(CLAVE_TEMA, normalizarPreferencia(preferencia));
  } catch {
    /* sin almacenamiento: el cambio vale para esta sesión */
  }
}

/** Marca <html data-theme> y ajusta el color de la barra del navegador móvil. */
export function aplicarTema(resuelto, doc = globalThis.document) {
  if (!doc?.documentElement) return;
  doc.documentElement.setAttribute("data-theme", resuelto);
  const meta = doc.querySelector('meta[name="theme-color"]');
  if (!meta) return;
  if (resuelto === "dark") {
    if (!meta.hasAttribute("data-claro")) meta.setAttribute("data-claro", meta.getAttribute("content") || "");
    meta.setAttribute("content", COLOR_BARRA_OSCURO);
  } else if (meta.hasAttribute("data-claro")) {
    meta.setAttribute("content", meta.getAttribute("data-claro"));
    meta.removeAttribute("data-claro");
  }
}

// ── Almacén reactivo (un solo estado para toda la app) ──
const oyentes = new Set();
let preferenciaActual = null;
let consultaSistema = null;

const sistemaEsOscuro = () => Boolean(consultaSistema?.matches);
const avisar = () => oyentes.forEach((f) => f());

export function obtenerPreferencia() {
  if (preferenciaActual === null) preferenciaActual = leerPreferencia();
  return preferenciaActual;
}
export function obtenerTema() {
  return resolverTema(obtenerPreferencia(), sistemaEsOscuro());
}
export function suscribirTema(fn) {
  oyentes.add(fn);
  return () => oyentes.delete(fn);
}
export function establecerPreferencia(nueva) {
  preferenciaActual = normalizarPreferencia(nueva);
  guardarPreferencia(preferenciaActual);
  aplicarTema(obtenerTema());
  avisar();
}

/** Se llama una vez al arrancar (main.jsx): aplica el tema y sigue los cambios externos. */
export function iniciarTema() {
  preferenciaActual = leerPreferencia();
  try {
    consultaSistema = globalThis.matchMedia?.("(prefers-color-scheme: dark)") ?? null;
    consultaSistema?.addEventListener?.("change", () => {
      if (obtenerPreferencia() === "auto") { aplicarTema(obtenerTema()); avisar(); }
    });
  } catch { consultaSistema = null; }
  // otra pestaña cambió la preferencia
  globalThis.addEventListener?.("storage", (e) => {
    if (e.key !== CLAVE_TEMA) return;
    preferenciaActual = leerPreferencia(); aplicarTema(obtenerTema()); avisar();
  });
  aplicarTema(obtenerTema());
}

/** Solo para pruebas: devuelve el almacén a su estado inicial. */
export function _reiniciarTema() { preferenciaActual = null; consultaSistema = null; oyentes.clear(); }
