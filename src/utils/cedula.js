// Normalización y validación de cédulas — única fuente de verdad.
//
// Formato canónico: solo dígitos (sin prefijo V-/E-, sin guion ni espacios).
// Es el formato en que `docentes.cedula` y `asistencias_diarias.cedula_docente`
// se guardan y contra el que las funciones SQL de marcaje comparan con `=`
// (horario_docente_hoy, registrar_asistencia, cruce de Ausentes, reporte RRHH).
// Cualquier ruta que guarde o envíe una cédula debe pasar por aquí; la
// migración 0108 lo refuerza en la base de datos como segunda barrera.
//
// El docente o el admin puede escribir "V-5174134", "V5174134" o "5174134":
// todos quedan como "5174134".
export function normalizarCedula(raw) {
  return String(raw ?? "").replace(/[^0-9]/g, "");
}

// Una cédula venezolana válida tiene entre 6 y 9 dígitos. Evita typos que
// crean identidades "fantasma" que nunca cruzan con `docentes`.
export function cedulaTieneFormatoValido(normalizada) {
  return /^\d{6,9}$/.test(normalizada);
}

// Mensaje único para toda la UI cuando el formato no es válido.
export const MSG_CEDULA_INVALIDA = "La cédula debe tener entre 6 y 9 dígitos (solo números).";
