import { expect, test, type Page } from '@playwright/test';
import { e2eDb } from './helpers/db';
import { PHONE, setTheme } from './responsive-audit';

/**
 * El cajón de ajustes del team de Track sigue al tema en cada aspecto: en
 * oscuro, el panel y todo lo que pinta un fondo grande adentro (en cada
 * pestaña) es oscuro; en claro, claro. Un reporte (#1055) mostró el cajón en
 * claro con el aspecto Líneas oscuro a 390. Se mira el color computado, no
 * capturas. Corre como otra persona (cookie zs_e2e_as): el aspecto es de la
 * cuenta y no se cruza con las demás pruebas.
 */

const WHO = 'track-team-looks@e2e.zerosoft.test';
const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;
const SHOTS = process.env.E2E_SHOTS_DIR;

/** Luminancia (0 a 1) de los fondos que ocupan buena parte del cajón; el más claro y el más oscuro. */
async function drawerBackgrounds(page: Page) {
  return page.getByTestId('track-project-drawer').evaluate((dialog) => {
    const lum = (css: string) => {
      const m = /rgba?\(([\d.]+),\s*([\d.]+),\s*([\d.]+)(?:,\s*([\d.]+))?\)/.exec(css);
      if (!m || (m[4] !== undefined && Number(m[4]) < 0.5)) return null;
      const [r, g, b] = [m[1], m[2], m[3]].map((v) => {
        const c = Number(v) / 255;
        return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const box = dialog.getBoundingClientRect();
    const out: Array<{ what: string; lum: number }> = [];
    const own = lum(getComputedStyle(dialog).backgroundColor);
    if (own !== null) out.push({ what: 'dialog', lum: own });
    for (const el of Array.from(dialog.querySelectorAll<HTMLElement>('*'))) {
      const r = el.getBoundingClientRect();
      // Solo superficies grandes (paneles, tarjetas, la barra de pestañas): no botones ni chips.
      if (r.width < box.width * 0.5 || r.height < 40) continue;
      const l = lum(getComputedStyle(el).backgroundColor);
      if (l !== null) out.push({ what: `${el.tagName.toLowerCase()}.${String(el.className).split(' ').join('.')}`, lum: l });
    }
    return out;
  });
}

test.describe('Track: el cajón de ajustes del team sigue al tema', () => {
  test.describe.configure({ timeout: 300_000 });

  test('en los cinco aspectos, claro y oscuro, a 390 y 1280', async ({ browser, baseURL }) => {
    const ctx0 = await browser.newContext({ baseURL });
    await ctx0.addCookies([{ name: 'zs_e2e_as', value: WHO, url: baseURL! }]);
    const req = ctx0.request;
    await req.get('/api/track/projects');
    const db = e2eDb();
    try {
      await db.execute({ sql: "UPDATE users SET onboarded_at = COALESCE(onboarded_at, datetime('now')) WHERE email = ?", args: [WHO] });
    } finally {
      db.close();
    }
    const res = await req.post('/api/track/projects', { data: { name: `Looks ${Math.random().toString(36).slice(2, 7)}` } });
    expect(res.ok(), await res.text()).toBeTruthy();
    const team = (await res.json()) as { id: string };

    const problems: string[] = [];
    try {
      for (const look of LOOKS) {
        expect((await req.put('/api/profile/look', { data: { look } })).ok()).toBeTruthy();
        for (const theme of ['light', 'dark'] as const) {
          for (const phone of look === 'lines' ? [true, false] : [true]) {
            const ctx = await browser.newContext({ baseURL, viewport: phone ? PHONE : { width: 1280, height: 860 }, ...(phone ? { hasTouch: true, isMobile: true } : {}) });
            await ctx.addCookies([{ name: 'zs_e2e_as', value: WHO, url: baseURL! }]);
            await setTheme(ctx, baseURL!, theme);
            const page = await ctx.newPage();
            await page.goto(`/en/app/track/team/${team.id}`, { waitUntil: 'networkidle' });
            await expect(page.locator('html')).toHaveAttribute('data-look', look);
            await page.getByTestId('track-project-settings').click();
            const drawer = page.getByTestId('track-project-drawer');
            await expect(drawer).toBeVisible();
            const tabs = drawer.locator('[data-testid^="track-settings-tab-"]');
            const n = await tabs.count();
            for (let i = 0; i < Math.max(n, 1); i++) {
              if (n) await tabs.nth(i).click();
              await page.waitForLoadState('networkidle', { timeout: 5_000 }).catch(() => undefined);
              const tab = n ? await tabs.nth(i).getAttribute('data-testid') : 'general';
              for (const bg of await drawerBackgrounds(page)) {
                const wrong = theme === 'dark' ? bg.lum > 0.4 : bg.lum < 0.25;
                if (wrong) problems.push(`${look} ${theme} ${phone ? 390 : 1280} ${tab}: ${bg.what} luminance ${bg.lum.toFixed(2)}`);
              }
            }
            if (SHOTS) await page.screenshot({ path: `${SHOTS}/track-team-settings-${look}-${theme}-${phone ? 390 : 1280}.png` });
            await ctx.close();
          }
        }
      }
    } finally {
      await req.put('/api/profile/look', { data: { look: 'current' } });
      await ctx0.close();
    }
    expect(problems, problems.join('\n')).toEqual([]);
  });
});
