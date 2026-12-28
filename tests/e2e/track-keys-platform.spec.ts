import { expect, test } from '@playwright/test';

/**
 * Track: el menú contextual de un issue (clic derecho en la lista) muestra los atajos con ⌘ y ⇧ en Mac y con
 * Ctrl y Shift en Windows y Linux, como ya lo hacía el menú ⋯ de la página del issue. Antes mostraba ⌘ en todos
 * lados (hallazgo de la pasada visual: las capturas de CI, en Linux, decían ⌘. y ⌘⇧M).
 */

const uid = () => Math.random().toString(36).slice(2, 8);

for (const [platform, mac] of [['Win32', false], ['MacIntel', true]] as const) {
  test(`menú contextual de la lista: atajos de ${mac ? 'Mac' : 'Windows'}`, async ({ page, request }) => {
    await page.addInitScript((p) => Object.defineProperty(Navigator.prototype, 'platform', { get: () => p }), platform);
    const team = (await (await request.post('/api/track/projects', { data: { name: `Keys ${uid()}` } })).json()) as { id: string };
    const res = await request.post(`/api/track/projects/${team.id}/issues`, { data: { title: `Keys ${uid()}` } });
    expect(res.ok(), await res.text()).toBe(true);
    const issue = (await res.json()) as { id: string };
    await page.setViewportSize({ width: 1280, height: 860 });
    await page.goto(`/en/app/track/team/${team.id}`);
    await page.locator(`[data-issue-key="${issue.id}"]`).first().click({ button: 'right', position: { x: 300, y: 10 } });
    const menu = page.getByTestId('track-context-menu');
    await expect(menu).toBeVisible();
    const keys = await menu.locator('kbd').allTextContents();
    expect(keys.length).toBeGreaterThan(5);
    if (mac) {
      expect(keys.some((k) => k.includes('⌘'))).toBe(true);
    } else {
      expect(keys.filter((k) => /[⌘⇧⌫]/.test(k))).toEqual([]);
      expect(keys.some((k) => k.startsWith('Ctrl+'))).toBe(true);
    }
    await page.keyboard.press('Escape');
    await expect(menu).toHaveCount(0);
  });
}
