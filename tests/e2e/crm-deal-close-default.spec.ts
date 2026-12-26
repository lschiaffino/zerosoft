import { expect, test, type APIResponse, type Browser, type Page } from '@playwright/test';
import { PHONE, check, setTheme, settle } from './responsive-audit';

/**
 * CRM: la fecha de cierre que propone el alta de un deal, como HubSpot. En el alta rápida
 * arranca en el último día del mes; con una etapa de ganado pasa a hoy y vuelve al fin de
 * mes con una abierta; el deal se crea con esa fecha. El formulario completo también la
 * propone. Las fechas esperadas salen del reloj del mismo navegador (no de la hora del
 * test). Después el alta rápida en los cinco aspectos, claro y oscuro, a 1280 y 390.
 * Workspace propio; datos inventados.
 */

const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;
const NAV = { timeout: 90_000 };
const SHOTS = process.env.LOOKS_SHOTS || (process.env.CI ? 'test-results/deal-close-shots' : '');
const uid = () => Math.random().toString(36).slice(2, 8);

async function ok<T = Record<string, unknown>>(res: Promise<APIResponse>): Promise<T> {
  const r = await res;
  expect(r.ok(), `${r.url()} → ${r.status()} ${await r.text().catch(() => '')}`).toBe(true);
  return (await r.json()) as T;
}

async function contextFor(browser: Browser, baseURL: string, email: string, phone: boolean, theme: 'light' | 'dark') {
  const ctx = await browser.newContext({ baseURL, viewport: phone ? PHONE : { width: 1280, height: 900 }, ...(phone ? { hasTouch: true, isMobile: true } : {}) });
  await ctx.addCookies([{ name: 'zs_e2e_as', value: email, url: baseURL }]);
  await setTheme(ctx, baseURL, theme);
  return ctx;
}

/** Hoy y fin de mes en el reloj del navegador (YYYY-MM-DD). */
async function browserDates(page: Page): Promise<{ today: string; monthEnd: string }> {
  return page.evaluate(() => {
    const d = new Date();
    const fmt = (x: Date) => `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
    return { today: fmt(d), monthEnd: fmt(new Date(d.getFullYear(), d.getMonth() + 1, 0)) };
  });
}

/** Abre el alta rápida de deals; si la página todavía no hidrató, reintenta. */
async function openQuickDeal(page: Page) {
  await page.goto('/en/app/crm/deals', { waitUntil: 'domcontentloaded' });
  await expect(async () => {
    if (!(await page.getByRole('dialog').isVisible())) await page.getByTestId('crm-quick-deal').first().click();
    await expect(page.getByRole('dialog').getByTestId('quick-create-fields')).toBeAttached({ timeout: 3_000 });
  }).toPass(NAV);
  return page.getByRole('dialog');
}

type Pipeline = { id: string; stages: Array<{ id: string; is_won: number; is_lost: number }> };

test('fecha de cierre propuesta al crear un deal: fin de mes, hoy si nace ganado; cinco aspectos', async ({ browser, baseURL }) => {
  test.setTimeout(600_000);
  const tag = uid();
  const email = `dealclose-${tag}@crm-dealclose-e2e.test`;
  const ctx = await contextFor(browser, baseURL!, email, false, 'light');
  await ok(ctx.request.post('/api/onboarding', { data: { kind: 'full', mode: 'team', name: 'Close', locale: 'en', apps: ['crm'] } }));
  await ctx.request.post('/api/tours', { data: { kind: 'off', off: true } });
  // Un pipeline propio: Lead, Demo (abiertas) y Won (ganada).
  const created0 = await ok<{ id: string }>(ctx.request.post('/api/crm/pipelines', { data: { name: `Close ${tag}` } }));
  for (const name of ['Lead', 'Demo', 'Won']) {
    const s = await ok<{ id: string }>(ctx.request.post(`/api/crm/pipelines/${created0.id}/stages`, { data: { name } }));
    if (name === 'Won') await ok(ctx.request.patch(`/api/crm/stages/${s.id}`, { data: { isWon: true } }));
  }
  const { rows } = await ok<{ rows: Pipeline[] }>(ctx.request.get('/api/crm/pipelines'));
  const pipeline = rows.find((p) => p.id === created0.id)!;
  const won = pipeline.stages.find((s) => s.is_won);
  const open = pipeline.stages.find((s) => !s.is_won && !s.is_lost);
  expect(won && open, 'etapas ganada y abierta').toBeTruthy();

  const errors: string[] = [];
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(`pageerror ${e.message}`));

  // Alta rápida: fin de mes; ganada → hoy; abierta otra vez → fin de mes.
  const dialog = await openQuickDeal(page);
  const { today, monthEnd } = await browserDates(page);
  const close = dialog.getByTestId('create-field-closeDate').locator('input');
  await expect(close).toHaveValue(monthEnd);
  await dialog.getByTestId('quick-create-stage').selectOption(won!.id);
  await expect(close).toHaveValue(today);
  await dialog.getByTestId('quick-create-stage').selectOption(open!.id);
  await expect(close).toHaveValue(monthEnd);
  await dialog.getByLabel('Name').fill(`Close ${tag}`);
  const [created] = await Promise.all([
    page.waitForResponse((r) => r.url().endsWith('/api/crm/deals') && r.request().method() === 'POST'),
    dialog.getByRole('button', { name: 'Create', exact: true }).click(),
  ]);
  expect(created.status()).toBe(201);
  expect(((await created.json()) as { close_date: string | null }).close_date).toBe(monthEnd);

  // Una fecha escrita a mano se respeta.
  const again = await openQuickDeal(page);
  const typed = again.getByTestId('create-field-closeDate').locator('input');
  await expect(typed).toHaveValue(monthEnd);
  await typed.fill('2031-03-15');
  await again.getByLabel('Name').fill(`Typed ${tag}`);
  const [typedRes] = await Promise.all([
    page.waitForResponse((r) => r.url().endsWith('/api/crm/deals') && r.request().method() === 'POST'),
    again.getByRole('button', { name: 'Create', exact: true }).click(),
  ]);
  expect(((await typedRes.json()) as { close_date: string | null }).close_date).toBe('2031-03-15');

  // Formulario completo: también fin de mes.
  await page.goto('/en/app/crm/deals/new?full=1', { waitUntil: 'domcontentloaded' });
  await expect(page.getByTestId('create-field-closeDate').locator('input')).toHaveValue(monthEnd, NAV);
  await ctx.close();

  for (const look of LOOKS) {
    for (const theme of ['light', 'dark'] as const) {
      for (const phone of [false, true]) {
        const c = await contextFor(browser, baseURL!, email, phone, theme);
        await ok(c.request.put('/api/profile/look', { data: { look } }));
        const p = await c.newPage();
        p.on('pageerror', (e) => errors.push(`pageerror ${e.message}`));
        const label = `deal-close ${look} ${theme} ${phone ? 390 : 1280}`;
        const d = await openQuickDeal(p);
        await expect(p.locator('html')).toHaveAttribute('data-look', look);
        const input = d.getByTestId('create-field-closeDate').locator('input');
        await expect(input).not.toHaveValue('');
        await settle(p);
        await check(p, label, { tap: phone });
        const b = await input.boundingBox();
        if (b) expect(b.x + b.width, label).toBeLessThanOrEqual((phone ? PHONE.width : 1280) + 1);
        const [sw, cw] = await p.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.clientWidth]);
        expect(sw, label).toBeLessThanOrEqual(cw + 1);
        if (SHOTS) await p.screenshot({ path: `${SHOTS}/${label.replace(/ /g, '-')}.png` });
        // Esc cierra el alta.
        await p.keyboard.press('Escape');
        await expect(p.getByRole('dialog')).toBeHidden();
        await c.close();
      }
    }
  }
  expect(errors, errors.join('\n')).toEqual([]);
});
