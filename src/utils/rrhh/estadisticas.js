// Indicadores estadísticos del formato RRHH (hoja ESTADISTICAS).
//
// Replica la metodología del formato oficial (horas = días × jornada,
// ausentismo = horas / horas laborables) PERO con las referencias
// corregidas. El archivo original tiene, entre otros:
//   · "Inasistencia injustificada" contando el código "04" en vez del "05"
//   · el último día del mes fuera de todos los rangos (J:AC en vez de J:AD)
//   · feriados/carnaval/semana santa escritos a mano (1, 0, 5)
//   · #REF! en las filas 17–30 de ESTADISTICAS
// Este módulo y las fórmulas que genera exportRRHH.js usan UNA sola
// definición; los tests comparan ambos.

import { CODIGOS, CODIGO_NORMAL, normalizarCodigo } from "./codigos.js";

export const COLUMNAS_ESTADISTICAS = CODIGOS.map(c => c.codigo); // N, 01…22 (el original omitía 21 y 22)

export function contarPorFila(fila, dias) {
  const out = Object.fromEntries(COLUMNAS_ESTADISTICAS.map(c => [c, 0]));
  for (const d of dias) {
    const cod = normalizarCodigo(fila.celdas[d.fecha]?.codigo);
    if (cod && cod in out) out[cod]++;
  }
  return out;
}

export function calcularEstadisticas(filas, dias, { diasNoLaborables = 0, horasJornada = 7 } = {}) {
  const porPersona = filas.map(f => ({ cedula: f.cedula, nombre: f.nombre, conteo: contarPorFila(f, dias) }));
  const total = Object.fromEntries(COLUMNAS_ESTADISTICAS.map(c => [c, 0]));
  for (const p of porPersona) for (const c of COLUMNAS_ESTADISTICAS) total[c] += p.conteo[c];

  const suma = (codigos) => codigos.reduce((s, c) => s + total[c], 0);
  const presencia = suma([CODIGO_NORMAL, "01", "02", "03", "04"]);
  // Justificadas = todo grupo "justificada" del catálogo (06–18 salvo 19, más 20), igual que el original.
  const justificadas = suma(CODIGOS.filter(c => c.grupo === "justificada").map(c => c.codigo));
  const injustificadas = total["05"];

  const diasLaborables = dias.length - diasNoLaborables;
  const personal = filas.length;
  const horasLaborables = diasLaborables * horasJornada * personal;

  return {
    porPersona, total,
    resumen: {
      diasLaborables, personal, horasLaborables,
      asistenciasNormales: presencia, horasAsistencia: presencia * horasJornada,
      ausenciasJustificadas: justificadas, horasJustificadas: justificadas * horasJornada,
      ausenciasInjustificadas: injustificadas, horasInjustificadas: injustificadas * horasJornada,
      ausentismoInvoluntario: horasLaborables ? (justificadas * horasJornada) / horasLaborables : 0,
      ausentismoVoluntario: horasLaborables ? (injustificadas * horasJornada) / horasLaborables : 0,
      repososMedicos: total["20"],
    },
  };
}
