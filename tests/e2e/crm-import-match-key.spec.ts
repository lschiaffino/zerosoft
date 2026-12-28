import { expect, test, type APIResponse, type Browser, type Page } from '@playwright/test';
import { PHONE, check, setTheme, settle } from './responsive-audit';

/**
 * CRM import: una propiedad de valor único como clave para encontrar los
 * registros a actualizar (el "unique identifier" del import de HubSpot). El
 * selector aparece solo cuando una propiedad única está mapeada; con ella, la
 * fila actualiza el contacto que tiene ese valor (aunque traiga otro email).
 * Después el paso de mapeo en los cinco aspectos a 390 (claro y oscuro
 * alternados) y a 1280 en oscuro, sin scroll lateral. Workspace propio; datos
 * inventados.
 */
const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;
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

/** Pega el CSV, lo lee y pasa al mapeo, con Customer ID en la propiedad única. */
async function toMapping(page: Page, csv: string) {
  await page.goto('/en/app/crm/settings?tab=import', { waitUntil: 'domcontentloaded' });
  await expect(page.getByTestId('crm-import-history')).toHaveAttribute('data-state', 'ready', { timeout: 90_000 });
  await page.getByTestId('imp-entity').selectOption('contacts');
  await page.getByTestId('imp-textarea').fill(csv);
  await page.getByTestId('imp-parse').click();
  await page.getByTestId('imp-next').click();
  await page.locator('[data-testid="imp-map-select"][data-col="2"]').selectOption('custom.customer_id');
  await expect(page.getByTestId('imp-match-field')).toBeVisible();
}

test('import: encontrar contactos por una propiedad única; cinco aspectos', async ({ browser, baseURL }) => {
  test.setTimeout(420_000);
  const tag = uid();
  const email = `umk-${tag}@crm-umk-e2e.test`;
  const ctx = await contextFor(browser, baseURL!, email, false, 'light');
  await ok(ctx.request.post('/api/onboarding', { data: { kind: 'full', mode: 'team', name: 'MatchKey', locale: 'en', apps: ['crm'] } }));
  await ctx.request.post('/api/tours', { data: { kind: 'off', off: true } });
  await ok(ctx.request.post('/api/crm/custom-fields', { data: { entity: 'contacts', name: 'customer_id', label: 'Customer ID', type: 'text', isUnique: true } }));
  const contact = await ok<{ id: string }>(
    ctx.request.post('/api/crm/contacts', { data: { firstName: 'Ana', email: `ana-${tag}@old.example`, custom: { customer_id: `C-${tag}` } } }),
  );
  const errors: string[] = [];
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(`pageerror ${e.message}`));
  page.on('response', (r) => {
    if (r.status() >= 500) errors.push(`${r.status()} ${r.url()}`);
  });

  const csv = ['Email,Job title,Customer ID', `ana-${tag}@new.example,CFO,c-${tag}`].join('\n');
  await page.goto('/en/app/crm/settings?tab=import', { waitUntil: 'domcontentloaded' });
  await expect(page.getByTestId('crm-import-history')).toHaveAttribute('data-state', 'ready', { timeout: 90_000 });
  await page.getByTestId('imp-entity').selectOption('contacts');
  await page.getByTestId('imp-textarea').fill(csv);
  await page.getByTestId('imp-parse').click();
  await page.getByTestId('imp-next').click();
  // Sin la propiedad única mapeada no hay selector de clave.
  await page.locator('[data-testid="imp-map-select"][data-col="2"]').selectOption('');
  await expect(page.getByTestId('imp-match-field')).toHaveCount(0);
  await page.locator('[data-testid="imp-map-select"][data-col="2"]').selectOption('custom.customer_id');
  const match = page.getByTestId('imp-match-field');
  await expect(match).toBeVisible();
  await expect(match).toHaveValue('');
  await match.selectOption('customer_id');
  await page.getByTestId('imp-mode-update').check();

  const sent = page.waitForResponse((r) => r.url().endsWith('/api/crm/import') && r.request().method() === 'POST', { timeout: 180_000 });
  await page.getByTestId('imp-run').click();
  const res = await sent;
  expect(JSON.parse(res.request().postData() ?? '{}')).toMatchObject({ matchField: 'customer_id' });
  await expect(page.getByTestId('imp-result')).toBeVisible({ timeout: 60_000 });
  await expect(page.getByTestId('imp-updated')).toHaveText('1');
  await expect(page.getByTestId('imp-created')).toHaveText('0');
  const after = await ok<{ contact: { email: string; job_title: string } }>(ctx.request.get(`/api/crm/contacts/${contact.id}`));
  expect(after.contact).toMatchObject({ email: `ana-${tag}@new.example`, job_title: 'CFO' });
  await ctx.close();

  // El paso de mapeo con el selector, en los cinco aspectos.
  const combos: Array<{ look: (typeof LOOKS)[number]; theme: 'light' | 'dark'; phone: boolean }> = [
    { look: 'current', theme: 'dark', phone: false },
    ...LOOKS.map((look, i) => ({ look, theme: i % 2 ? ('dark' as const) : ('light' as const), phone: true })),
  ];
  for (const { look, theme, phone } of combos) {
    const c = await contextFor(browser, baseURL!, email, phone, theme);
    try {
      await ok(c.request.put('/api/profile/look', { data: { look } }));
      const p = await c.newPage();
      p.on('pageerror', (e) => errors.push(`${look} pageerror ${e.message}`));
      await toMapping(p, csv);
      await settle(p);
      await expect(p.locator('html')).toHaveAttribute('data-look', look);
      // El mapeo entra entero: sin scroll interno que deje los selectores fuera de la vista.
      const [sw, cw] = await p.locator('.imp-map').evaluate((el) => [el.scrollWidth, el.clientWidth]);
      expect(sw, `${look} ${phone ? 390 : 1280}`).toBeLessThanOrEqual(cw + 1);
      await p.getByTestId('imp-match-field').scrollIntoViewIfNeeded();
      await check(p, `crm import match key ${look} ${theme} ${phone ? 390 : 1280}`, { tap: phone });
    } finally {
      await c.close();
    }
  }
  expect(errors, errors.join('\n')).toEqual([]);
});
