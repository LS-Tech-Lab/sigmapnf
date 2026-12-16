// tests/visual/a11y-rrhh.spec.js
//
// Accesibilidad (axe-core) de "Reporte RRHH" en claro y oscuro, con 'color-contrast'
// activado. La pantalla llegó después del modo oscuro y no estaba en a11y.spec.js ni en
// a11y-oscuro.spec.js. Recorre los estados con color propio: bandeja de excepciones con
// avisos, editor de celda, vista del formato, feriados/novedades y reporte bloqueado.

import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { loginComoFake, FAKE_PROFILE_ADMIN } from './mockSupabase.js';

const PERFIL_RRHH = {
  ...FAKE_PROFILE_ADMIN,
  rol: 'qa_visual_rrhh',
  sede_id: 'sede-qa',
  rol_info: {
    ...FAKE_PROFILE_ADMIN.rol_info,
    nombre: 'qa_visual_rrhh',
    label: 'QA Visual RRHH',
    permisos: {
      puedeVerReporteAsistencias: true,
      puedeVerReporteRRHH: true,
      puedeAutorizarReporteRRHH: true,
      puedeGestionarNovedadesRRHH: true,
    },
  },
};

// Reloj fijo: la pantalla abre en el mes anterior a "hoy" (noviembre 2026).
const HOY = new Date('2026-12-14T12:00:00-04:00');

const celda = (cedula, fecha, extra) => ({
  cedula, fecha, codigo: 'N', codigoAuto: 'N', requiereRevision: false, origen: 'AUTO', ...extra,
});

function respuestaReporte(estado) {
  return {
    ok: true,
    reporte: {
      id: 1, sede_id: 'sede-qa', programa: '', anio: 2026, mes: 11, estado,
      huella: estado === 'LISTO' ? null : 'a'.repeat(64),
      personal: [
        { cedula: '10000001', nombre: 'PÉREZ ANA' },
        { cedula: '10000002', nombre: 'ROJAS LUIS', sinCedula: true },
      ],
      advertencias: {
        totalDiasHabiles: 21,
        diasSinRegistros: ['2026-11-05'],
        sinCedula: [{ nombre: 'ROJAS LUIS' }],
        scansHuerfanos: [{ cedula: '99999999', nombre: 'Desconocido', dias: ['2026-11-04'] }],
      },
    },
    celdas: [
      celda('10000001', '2026-11-02'),
      celda('10000001', '2026-11-03', { codigo: '02', codigoAuto: '02', requiereRevision: true, motivo: 'Entrada tarde sin justificación' }),
      celda('10000001', '2026-11-04', { codigo: '06', codigoAuto: '05', requiereRevision: true, revisadoPor: 'QA', nota: 'Constancia' }),
      celda('10000002', '2026-11-03', { codigo: '05', codigoAuto: '05', requiereRevision: true, motivo: 'Sin registro' }),
    ],
  };
}

// `extra.permisos` se suma a los del perfil; `extra.rutas`, a las rutas simuladas.
async function abrirRRHH(page, tema, estado = 'LISTO', extra = {}) {
  await page.clock.setFixedTime(HOY);
  await page.addInitScript((t) => { try { localStorage.setItem('sigma-tema', t); } catch { /* sin almacenamiento */ } }, tema);
  await loginComoFake(page, {
    perfil: extra.permisos
      ? { ...PERFIL_RRHH, rol_info: { ...PERFIL_RRHH.rol_info, permisos: { ...PERFIL_RRHH.rol_info.permisos, ...extra.permisos } } }
      : PERFIL_RRHH,
    rutasExtra: {
      ...(extra.rutas || {}),
      '/rpc/rrhh_obtener_reporte': respuestaReporte(estado),
      '/sedes': [{ id: 'sede-qa', nombre: 'Sede QA', activa: true, orden: 1 }],
      '/feriados_rrhh': [{ id: 1, fecha: '2026-11-18', codigo: '09', nombre: 'Feriado QA', sede_id: null }],
      '/novedades_rrhh': [{ id: 1, cedula: '10000001', fecha_desde: '2026-11-09', fecha_hasta: '2026-11-10', codigo: '20', nota: 'Reposo' }],
      '/docentes': [{ cedula: '10000001', nombre_display: 'PÉREZ ANA', nombre_raw: 'PEREZ ANA' }],
    },
  });
  // El perfil entra por la pestaña "Reporte", que espera el lapso como texto ("2-2026");
  // el mock compartido lo devuelve como número. Esta ruta, registrada después, tiene prioridad.
  await page.route('**/rest/v1/trimestres*', (route) => route.fulfill({
    status: 200, json: [{ lapso: '2-2026', estado: 'activo', fecha_inicio: null, fecha_fin: null }],
  }));
  await page.goto('/');
  await page.getByRole('tab', { name: /reporte rrhh/i }).click();
  await expect(page.getByRole('heading', { name: /reporte de asistencia para rrhh/i })).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('html')).toHaveAttribute('data-theme', tema === 'oscuro' ? 'dark' : 'light');
}

async function sinViolacionesGraves(page, estado) {
  const { violations } = await new AxeBuilder({ page }).analyze();
  const graves = violations
    .filter(v => v.impact === 'critical' || v.impact === 'serious')
    .flatMap(v => v.nodes.map(n => `[${v.id}] ${n.target.join(' ')} — ${(n.failureSummary || '').replace(/\n/g, ' ')}`));
  // soft: se revisan todos los estados en una sola corrida.
  expect.soft(graves, `violaciones en: ${estado}`).toEqual([]);
}

for (const tema of ['claro', 'oscuro']) {
  test.describe(`Accesibilidad Reporte RRHH — ${tema}`, () => {
    test('bandeja, editor, formato y novedades', async ({ page }) => {
      await abrirRRHH(page, tema);
      await expect(page.getByRole('heading', { name: /excepciones a revisar/i })).toBeVisible();
      await sinViolacionesGraves(page, 'bandeja con avisos');

      await page.getByRole('button', { name: 'Revisar', exact: true }).first().click();
      await expect(page.getByRole('region', { name: /revisión de celda/i })).toBeVisible();
      await sinViolacionesGraves(page, 'editor de celda');
      await page.getByRole('button', { name: /cerrar editor/i }).click();

      await page.getByRole('tab', { name: /vista del formato/i }).click();
      await expect(page.getByRole('rowheader', { name: /pérez ana/i })).toBeVisible();
      await sinViolacionesGraves(page, 'vista del formato');

      await page.getByRole('tab', { name: /feriados y novedades/i }).click();
      await expect(page.getByText(/feriado qa/i)).toBeVisible();
      await sinViolacionesGraves(page, 'feriados y novedades');
    });

    test('personal administrativo (horarios en 12 horas, choque, persona inactiva)', async ({ page }) => {
      await abrirRRHH(page, tema, 'LISTO', {
        permisos: { puedeEditarDocentes: true, puedeEditarHorarios: true },
        rutas: {
          '/personal_admin': [
            { id: 1, cedula: '10000001', nombre: 'PÉREZ ANA', cargo: 'ASISTENTE ADMINISTRATIVO', condicion: 'ORDINARIO', programa: '', activo: true },
            { id: 2, cedula: '10000009', nombre: 'GÓMEZ BETO', cargo: 'COORDINADOR ADMINISTRATIVO', condicion: null, programa: '', activo: false },
          ],
          '/horarios_admin': [
            { personal_id: 1, dia: 'LUNES', bloque: 'MATUTINO', hora_inicio: '07:30:00', hora_fin: '13:00:00' },
            { personal_id: 1, dia: 'MARTES', bloque: 'VESPERTINO', hora_inicio: '13:00:00', hora_fin: '17:30:00' },
          ],
          '/rpc/rrhh_cruce_admin_docente': { ok: true, cruce: { admin: [], clases: [
            { cedula: '10000001', nombre: 'PÉREZ ANA', lapso: '2-2026', dia: 'LUNES', hora: '09:45 - 12:00 AM', programa: 'PNF Informática' },
          ] } },
        },
      });
      await page.getByRole('tab', { name: /personal administrativo/i }).click();
      await expect(page.getByText(/Matutino 7:30/)).toBeVisible();          // leyenda en 12 horas
      await expect(page.getByText(/1 choque con clases/)).toBeVisible();
      await expect(page.getByText('Inactivo')).toBeVisible();
      await sinViolacionesGraves(page, 'personal administrativo');
    });

    test('reporte autorizado (bloqueado, con huella)', async ({ page }) => {
      await abrirRRHH(page, tema, 'AUTORIZADO');
      await expect(page.getByText(/ya no puede modificarse/i)).toBeVisible();
      await sinViolacionesGraves(page, 'reporte autorizado');
    });
  });
}
