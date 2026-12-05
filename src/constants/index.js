// ========== Constantes globales ==========
export const DAYS = ["LUNES", "MARTES", "MIÉRCOLES", "JUEVES", "VIERNES"];

// Trimestres académicos: 3 por año (1-YYYY, 2-YYYY, 3-YYYY).
// Las fechas exactas las define la programación académica aprobada.
// La lógica de cálculo dinámico está en src/utils/lapso.js

export const ALL_TRAYECTOS = [
  "INICIAL",
  "1-1", "1-2", "1-3",
  "2-1", "2-2", "2-3",
  "3-1", "3-2", "3-3",
  "4-1", "4-2", "4-3"
];

export const DEFAULT_PROGRAMAS = [
  "PNF Informática",
  "PNF Contaduría Pública",
  "PNF Agroalimentación",
  "PNF Educación Especial"
];

export const TRAYECTO_COLORS = {
  "INICIAL": "#7c5cc4",
  "1-1": "#1f3f93", "1-2": "#183274", "1-3": "#17327a",
  "2-1": "#b3362d", "2-2": "#8f2820", "2-3": "#7a211b",
  "3-1": "#a35505", "3-2": "#8f4a06", "3-3": "#7a4308",
  "4-1": "#1a7a55", "4-2": "#16694a", "4-3": "#124d38",
};

export const TRAYECTO_BG = {
  "INICIAL": "#F5F3FF",
  "1-1": "#eef2fb", "1-2": "#dde5f5", "1-3": "#bccbea",
  "2-1": "#fbeeec", "2-2": "#f6dcd8", "2-3": "#f0c4c0",
  "3-1": "#fbf5e6", "3-2": "#f6ebc8", "3-3": "#ecd9a6",
  "4-1": "#ecf6f0", "4-2": "#d3ebdf", "4-3": "#b5dec9",
};

// Fix UX-5/SEC-3 (auditoría QA 5/jul/2026, fases 1-2): antes, cada componente que
// pintaba color por trayecto leía TRAYECTO_BG/TRAYECTO_COLORS e inyectaba el
// valor vía style={{...}} inline — bloqueaba poder quitar 'unsafe-inline' de
// la CSP (SEC-3). Como el dominio es fijo (13 trayectos, hardcodeados arriba,
// nunca cambian en runtime), se puede resolver con clases CSS fijas en vez
// de estilo inline. trayectoClass() devuelve el sufijo de clase; las 13
// combinaciones (--trayecto-bg/--trayecto-color/--tag-bg/--tag-color/
// --badge-bg/--badge-color/--dot-color/--clase-bg/--clase-color/
// --clase-shadow/--clase-border/--fill-color) están definidas en index.css.
// Uso: className={`dv-trayecto-badge ${trayectoClass(t)}`}
export function trayectoClass(trayecto) {
  const key = (trayecto ?? "").toString().trim().toLowerCase();
  return key ? `trayecto-${key}` : "trayecto-desconocido";
}

export const BLOQUES_DIURNO = [
  { inicio: "7:30AM", fin: "8:15AM", label: "7:30 – 8:15 AM" },
  { inicio: "8:15AM", fin: "9:00AM", label: "8:15 – 9:00 AM" },
  { inicio: "9:00AM", fin: "9:45AM", label: "9:00 – 9:45 AM" },
  { inicio: "9:45AM", fin: "10:30AM", label: "9:45 – 10:30 AM" },
  { inicio: "10:30AM", fin: "11:15AM", label: "10:30 – 11:15 AM" },
  { inicio: "11:15AM", fin: "12:00PM", label: "11:15 AM – 12:00 PM" },
];

export const BLOQUES_VESPERTINO = [
  { inicio: "1:00PM", fin: "1:45PM", label: "1:00 – 1:45 PM" },
  { inicio: "1:45PM", fin: "2:30PM", label: "1:45 – 2:30 PM" },
  { inicio: "2:30PM", fin: "3:15PM", label: "2:30 – 3:15 PM" },
  { inicio: "3:15PM", fin: "4:00PM", label: "3:15 – 4:00 PM" },
  { inicio: "4:00PM", fin: "4:45PM", label: "4:00 – 4:45 PM" },
  { inicio: "4:45PM", fin: "5:30PM", label: "4:45 – 5:30 PM" },
];

// Caso particular PNF Agroalimentación (Cabimas): turno "MIXTO", continuo
// de 7:00 AM a 4:00 PM (12 bloques de 45 min, sin el corte 12:00-1:00 pm
// que separa DIURNO/VESPERTINO en el resto de los PNF). Viene del Excel
// estándar de la institución (hoja CONFIGURACIÓN > TURNOS DISPONIBLES).
// Sirve como esqueleto inicial de la grilla — buildBloquesDinamicos()
// (src/utils/turno.js) la ajusta con los horarios reales cargados, por si
// la institución reajusta las horas en un trimestre futuro.
export const BLOQUES_MIXTO = [
  { inicio: "7:00AM", fin: "7:45AM", label: "7:00 – 7:45 AM" },
  { inicio: "7:45AM", fin: "8:30AM", label: "7:45 – 8:30 AM" },
  { inicio: "8:30AM", fin: "9:15AM", label: "8:30 – 9:15 AM" },
  { inicio: "9:15AM", fin: "10:00AM", label: "9:15 – 10:00 AM" },
  { inicio: "10:00AM", fin: "10:45AM", label: "10:00 – 10:45 AM" },
  { inicio: "10:45AM", fin: "11:30AM", label: "10:45 – 11:30 AM" },
  { inicio: "11:30AM", fin: "12:15PM", label: "11:30 AM – 12:15 PM" },
  { inicio: "12:15PM", fin: "1:00PM", label: "12:15 – 1:00 PM" },
  { inicio: "1:00PM", fin: "1:45PM", label: "1:00 – 1:45 PM" },
  { inicio: "1:45PM", fin: "2:30PM", label: "1:45 – 2:30 PM" },
  { inicio: "2:30PM", fin: "3:15PM", label: "2:30 – 3:15 PM" },
  { inicio: "3:15PM", fin: "4:00PM", label: "3:15 – 4:00 PM" },
];

export const ROL_SIDEBAR = {
  admin:          { label: "Administrador",  color: "#A78BFA" },
  coordinador:    { label: "Coordinador",    color: "#60A5FA" },
  secretario:     { label: "Secretario",     color: "#34D399" },
  administrativo: { label: "Administrativo", color: "#94A3B8" },
  operador_qr:    { label: "Operador QR",    color: "#34D399" },
};

// Fix UX-5/SEC-3 Fase 3 (auditoría QA 5/jul/2026): el color de rol combina dos
// dominios fijos — los 5 de ROL_SIDEBAR (arriba, roles del sistema) y los
// 10 de COLORES_PRESET (usuarios/shared.jsx, roles personalizados vía
// ModalRol). Juntos son 14 valores únicos conocidos, no un color arbitrario
// — se resuelven con clases .role-color--<slug> (src/index.css) en vez de
// style inline. Si se agrega un color a COLORES_PRESET, replicar aquí Y en
// las clases de index.css para que no quede fuera de la lista.
// IMPORTANTE: esto es solo la mitad frontend — la BD (tabla `roles`,
// columna `color`) sigue aceptando texto libre hasta que se aplique la
// migración 0052 con el CHECK correspondiente (ver nota en esa migración).
const ROLE_COLOR_SLUGS = {
  "#A78BFA": "sb-admin",
  "#60A5FA": "sb-coordinador",
  "#34D399": "sb-verde",
  "#94A3B8": "sb-administrativo",
  "var(--color-role-coord)": "role-coord",
  "var(--brand-600)": "brand",
  "#0F766E": "teal",
  "var(--color-text-mid)": "mid",
  "var(--color-success)": "success",
  "var(--color-danger)": "danger",
  "var(--color-warning)": "warning",
  "#0891B2": "cyan",
  "#9333EA": "purple",
  "#BE185D": "pink",
};
export function roleColorClass(color) {
  const key = (color ?? "").toString().trim();
  return `role-color--${ROLE_COLOR_SLUGS[key] || "default"}`;
}

// Fix UX-5/SEC-3 Fase 4 (auditoría QA 5/jul/2026): a diferencia de trayecto/rol/
// configs (dominios ya fijos), el % de una barra de progreso es un valor
// REALMENTE continuo (0-100, cualquier decimal) — no hay forma de
// enumerarlo sin perder precisión. Se decidió bucketizar a incrementos de
// 5% (21 clases fijas .w-pct-0 … .w-pct-100 en index.css) en vez de dejarlo
// inline permanentemente. Pierde precisión visual (±2.5% en el peor caso),
// gana el cierre completo de SEC-3 para este tipo de dato.
// Afecta: ResumenView.jsx, ReporteRango.jsx, AdminQRPanel.jsx.
export function pctClass(pct) {
  const n = Number.isFinite(pct) ? pct : 0;
  const bucket = Math.max(0, Math.min(100, Math.round(n / 5) * 5));
  return `w-pct-${bucket}`;
}

// NAV_ITEMS eliminado — reemplazado por buildNavGroups.js (código muerto, auditoría §5.4)

// ⚠️ Este objeto tiene un espejo en CSS: ver sección "Clases espejo del
// objeto S" al final de src/index.css (.s-card, .s-th, .s-td, .s-input,
// .s-select, .s-btn, .s-badge). Si cambias un valor aquí, replica el
// cambio allá — algunos .jsx ya migraron a las clases CSS y otros aún
// usan este objeto directamente (migración en curso, UX-5 fase 4).
export const S = {
  card: { background: "#fff", borderRadius: 10, border: "1px solid #e3e0d8", boxShadow: "0 1px 0 rgba(20,24,31,0.04)", overflow: "hidden" },
  th: { padding: "11px 14px", fontSize: 11, fontWeight: 600, color: "#5b6272", textAlign: "left", borderBottom: "1px solid #e3e0d8", background: "#fbfaf7", textTransform: "uppercase", letterSpacing: "0.08em" },
  td: { padding: "11px 14px", fontSize: 13, borderTop: "1px solid #e3e0d8", color: "#343b48" },
  badge: (bg, col) => ({ background: bg, color: col, borderRadius: 999, padding: "3px 10px", fontSize: 12, fontWeight: 600, display: "inline-flex", alignItems: "center", gap: 4 }),
  btn: (active) => ({
    padding: "7px 16px", borderRadius: 6, border: "1px solid",
    borderColor: active ? "#14181f" : "#cbc7bc", background: active ? "#14181f" : "#fff",
    color: active ? "#fff" : "#343b48", cursor: "pointer", fontSize: 13,
    fontWeight: active ? 600 : 500, transition: "background 0.13s, border-color 0.13s, color 0.13s",
  }),
  select: { fontSize: 13, padding: "7px 12px", borderRadius: 6, border: "1px solid #cbc7bc", background: "#fff", color: "#14181f", cursor: "pointer", fontWeight: 500 },
  input: { fontSize: 13, padding: "7px 12px", borderRadius: 6, border: "1px solid #cbc7bc", background: "#fff", color: "#14181f", outline: "none", fontWeight: 500 },
};

// ── MEJORA #11: Configuración de turnos ─────────────────────────────────────
// Para activar el turno NOCTURNO, cambia `habilitado: false` a `true`.
// No se requiere modificar ningún otro archivo.
export const TURNOS_CONFIG = [
  {
    id:         "DIURNO",
    label:      "Diurno",
    hora:       "7:30 AM – 12:00 PM",
    inicioMin:  450,   // 7:30
    finMin:     720,   // 12:00
    habilitado: true,
  },
  {
    id:         "VESPERTINO",
    label:      "Vespertino",
    hora:       "1:00 PM – 5:30 PM",
    inicioMin:  780,   // 13:00
    finMin:     1050,  // 17:30
    habilitado: true,
  },
  {
    id:         "MIXTO",
    label:      "Mixto",
    hora:       "7:00 AM – 4:00 PM",
    inicioMin:  420,   // 7:00
    finMin:     960,   // 16:00
    habilitado: true,  // PNF Agroalimentación (Cabimas) usa este turno
  },
  {
    id:         "NOCTURNO",
    label:      "Nocturno",
    hora:       "6:00 PM – 9:30 PM",
    inicioMin:  1080,  // 18:00
    finMin:     1290,  // 21:30
    habilitado: false, // Cambiar a true cuando la institución active este turno
  },
];
