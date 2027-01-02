import { expect, test } from '@playwright/test';
import { ownWorkspace } from './helpers/own-workspace';
import { switchLook } from './helpers/look';

/**
 * Resumen de Track a 390px en los cinco aspectos (pasada de QA): la tabla entra entera en su caja (en Retro se
 * cortaba la columna Triage) y el nombre del cycle en curso va en un renglón (antes la celda del cycle quedaba
 * en cinco renglones porque Vencidos y Triage se llevaban 110px cada una). Cuenta propia: el aspecto es de la
 * cuenta y no se toca el de la demo compartida.
 */

ownWorkspace('track-overview-phone');
test.describe.configure({ mode: 'serial' });

const uid = () => Math.random().toString(36).slice(2, 8);
const day = (offset: number) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);
let seeded = false;

for (const look of ['current', 'lines', 'classic', 'liquid', 'retro'] as const) {
  test(`resumen a 390 en ${look}: la tabla entra y el cycle va en un renglón`, async ({ page }) => {
    if (!seeded) {
      const team = await page.request.post('/api/track/projects', { data: { name: `Phone ${uid()}` } });
      expect(team.ok(), await team.text()).toBe(true);
      const { id } = (await team.json()) as { id: string };
      const cycle = await page.request.post(`/api/track/projects/${id}/cycles`, { data: { name: 'Sprint 12', startAt: day(-3), endAt: day(10) } });
      expect(cycle.ok(), await cycle.text()).toBe(true);
      seeded = true;
    }
    await page.setViewportSize({ width: 390, height: 844 });
    await switchLook(page, look);
    try {
      await page.goto('/en/app/track');
      const wrap = page.locator('.track-overview').first();
      const table = wrap.getByRole('table');
      await expect(table).toBeVisible();
      const wrapBox = (await wrap.boundingBox())!;
      // Cada encabezado termina dentro de la caja de la tabla (nada cortado a la derecha).
      for (const th of await table.locator('th').all()) {
        if (!(await th.isVisible())) continue;
        const box = (await th.boundingBox())!;
        expect(box.x + box.width, `${look}: un encabezado se sale de la tabla`).toBeLessThanOrEqual(wrapBox.x + wrapBox.width + 0.5);
      }
      expect(await wrap.evaluate((el) => el.scrollWidth - el.clientWidth), `${look}: la tabla tiene scroll lateral`).toBeLessThanOrEqual(1);
      // El nombre del cycle en un renglón.
      const name = table.locator('.track-overview-cycle-name').first();
      await expect(name).toBeVisible();
      const lines = await name.evaluate((el) => {
        const cs = getComputedStyle(el);
        const lh = parseFloat(cs.lineHeight) || parseFloat(cs.fontSize) * 1.3;
        return Math.round(el.getBoundingClientRect().height / lh);
      });
      expect(lines, `${look}: el nombre del cycle ocupa más de un renglón`).toBeLessThanOrEqual(1);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
    } finally {
      await page.request.put('/api/profile/look', { data: { look: 'current' } });
    }
  });
}
