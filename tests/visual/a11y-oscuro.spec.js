// tests/visual/a11y-oscuro.spec.js
//
// Modo oscuro (rehecho, ver docs/MODO_OSCURO.md y UX-13 en docs/AUDITORIA_INDICE.md).
// La primera versión del modo oscuro se revirtió en julio porque dejó menús y reportes
// rotos en asistencias sin que nada lo detectara. Esta prueba es la red de seguridad
// que faltaba: recorre las pantallas con el tema "oscuro" activo y exige que axe-core
// NO encuentre ninguna violación crítica/seria — con 'color-contrast' ACTIVADO, que es
// justo la regla que atrapa texto ilegible (oscuro sobre oscuro).
//
// A diferencia de a11y.spec.js, aquí NO se desactiva 'color-contrast' en login, selector
// ni escaneo: las superficies que antes daban falsos positivos (gradientes) ahora tienen
// colores sólidos verificados, y es precisamente donde un modo oscuro se rompe primero.
//
// El tema se fija por localStorage (misma clave que usa la app: 'sigma-tema'), antes de
// cargar la página, igual que lo haría alguien que ya eligió "Oscuro" en su menú.

import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { loginComoFake, FAKE_PROFILE_ADMIN } from './mockSupabase.js';

const CLAVE_TEMA = 'sigma-tema';

function sinViolacionesGraves(resultados) {
  const graves = resultados.violations.filter(v => v.impact === 'critical' || v.impact === 'serious');
  if (graves.length > 0) {
    const detalle = graves
      .map(v => {
        const nodos = v.nodes
          .map(n => {
            const selector = Array.isArray(n.target) ? n.target.join(' ') : String(n.target);
            const resumen = (n.failureSummary || '').replace(/\n/g, ' ');
            return `    · selector: ${selector}\n      resumen: ${resumen}`;
          })
          .join('\n');
        return `- [${v.impact}] ${v.id}: ${v.help} (${v.nodes.length} elemento(s))\n${nodos}`;
      })
      .join('\n');
    throw new Error(`Violaciones de accesibilidad en MODO OSCURO (críticas/serias):\n${detalle}`);
  }
}

async function activarOscuro(page) {
  await page.addInitScript((clave) => { try { localStorage.setItem(clave, 'oscuro'); } catch { /* sin almacenamiento */ } }, CLAVE_TEMA);
}
async function exigirOscuro(page) {
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
}

test.describe('Accesibilidad en MODO OSCURO (contraste activado)', () => {
  test('login: tema oscuro aplicado y sin violaciones críticas/serias', async ({ page }) => {
    await activarOscuro(page);
    await page.goto('/');
    await expect(page.getByLabel(/correo|email/i).first()).toBeVisible({ timeout: 15_000 });
    await exigirOscuro(page);
    sinViolacionesGraves(await new AxeBuilder({ page }).analyze());
  });

  test('selector de módulos: sin violaciones críticas/serias', async ({ page }) => {
    await activarOscuro(page);
    await loginComoFake(page);
    await page.goto('/');
    await expect(page.getByText(/bienvenido/i)).toBeVisible({ timeout: 15_000 });
    await exigirOscuro(page);
    sinViolacionesGraves(await new AxeBuilder({ page }).analyze());
  });

  test('escaneo QR (/scan, ruta pública): sin violaciones críticas/serias', async ({ page }) => {
    await activarOscuro(page);
    await page.goto('/scan?token=qa-visual-token');
    await expect(page.getByRole('button', { name: /marcar entrada/i })).toBeVisible({ timeout: 15_000 });
    await exigirOscuro(page);
    sinViolacionesGraves(await new AxeBuilder({ page }).analyze());
  });

  test('usuarios y roles (Administración): sin violaciones críticas/serias', async ({ page }) => {
    await activarOscuro(page);
    await loginComoFake(page, { perfil: FAKE_PROFILE_ADMIN });
    await page.goto('/');
    await expect(page.getByRole('heading', { name: /gestión de usuarios y roles/i })).toBeVisible({ timeout: 15_000 });
    await exigirOscuro(page);
    sinViolacionesGraves(await new AxeBuilder({ page }).analyze());
  });

  test('sedes y programas (Administración): sin violaciones críticas/serias', async ({ page }) => {
    await activarOscuro(page);
    await loginComoFake(page, { perfil: FAKE_PROFILE_ADMIN });
    await page.goto('/');
    await expect(page.getByRole('heading', { name: /gestión de usuarios y roles/i })).toBeVisible({ timeout: 15_000 });
    await page.getByRole('tab', { name: /sedes/i }).click();
    await expect(page.getByRole('heading', { name: /sedes y programas/i })).toBeVisible({ timeout: 15_000 });
    sinViolacionesGraves(await new AxeBuilder({ page }).analyze());
  });
});

test.describe('Preferencia de apariencia', () => {
  test('el oscuro NO se impone: con el dispositivo en oscuro y sin preferencia guardada, la app queda en claro', async ({ browser }) => {
    const ctx = await browser.newContext({ colorScheme: 'dark' });
    const page = await ctx.newPage();
    await page.goto('/');
    await page.evaluate((c) => localStorage.removeItem(c), CLAVE_TEMA);
    await page.reload();
    await expect(page.getByLabel(/correo|email/i).first()).toBeVisible({ timeout: 15_000 });
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    await ctx.close();
  });

  test('"Automático" sigue la configuración del dispositivo', async ({ browser }) => {
    const ctx = await browser.newContext({ colorScheme: 'dark' });
    await ctx.addInitScript((c) => { try { localStorage.setItem(c, 'auto'); } catch { /* sin almacenamiento */ } }, CLAVE_TEMA);
    const page = await ctx.newPage();
    await page.goto('/');
    await expect(page.getByLabel(/correo|email/i).first()).toBeVisible({ timeout: 15_000 });
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await ctx.close();
  });

  test('elegir "Oscuro" en el menú de usuario se aplica, se guarda y sobrevive a una recarga', async ({ page }) => {
    await loginComoFake(page, { perfil: FAKE_PROFILE_ADMIN });
    await page.goto('/');
    await expect(page.getByRole('heading', { name: /gestión de usuarios y roles/i })).toBeVisible({ timeout: 15_000 });
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    await page.getByRole('button', { name: /menú de usuario/i }).first().click();
    await page.getByRole('radio', { name: /oscuro/i }).click();
    await exigirOscuro(page);
    expect(await page.evaluate((c) => localStorage.getItem(c), CLAVE_TEMA)).toBe('oscuro');
    await page.reload();
    await expect(page.getByRole('heading', { name: /gestión de usuarios y roles/i })).toBeVisible({ timeout: 15_000 });
    await exigirOscuro(page);
  });
});
