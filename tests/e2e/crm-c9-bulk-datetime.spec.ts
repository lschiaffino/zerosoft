import { expect, test, type Browser, type Page } from '@playwright/test';
import { PHONE, check, setTheme, settle } from './responsive-audit';

/**
 * CRM C9: edición en masa de una propiedad propia de fecha y hora. En la tabla
 * de contactos se eligen dos, "Editar" ofrece la propiedad con un campo de
 * fecha y hora, y la hora local (Nueva York) se guarda como el instante en UTC
 * en los dos. La barra abierta pasa la auditoría en el aspecto por defecto a
 * 1280 (claro y oscuro) y en los cinco a 390 (claro y oscuro alternados). Un
 * workspace propio; datos inventados.
 */
const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;
const uid = () => Math.random().toString(36).slice(2, 8);

async function ok<T>(res: Promise<import('@playwright/test').APIResponse>): Promise<T> {
  const r = await res;
  expect(r.ok(), `${r.url()} → ${r.status()} ${await r.text().catch(() => '')}`).toBe(true);
  return (await r.json()) as T;
}

async function contextFor(browser: Browser, baseURL: string, email: string, phone: boolean, theme: 'light' | 'dark') {
  const ctx = await browser.newContext({
    baseURL,
    timezoneId: 'America/New_York',
    viewport: phone ? PHONE : { width: 1280, height: 860 },
    ...(phone ? { hasTouch: true, isMobile: true } : {}),
  });
  await ctx.addCookies([{ name: 'zs_e2e_as', value: email, url: baseURL }]);
  await setTheme(ctx, baseURL, theme);
  return ctx;
}

/** Elige los contactos de la búsqueda y abre "Editar" con la propiedad de fecha y hora. */
async function openBulkEdit(page: Page, tag: string, phone: boolean) {
  await page.goto(`/en/app/crm/contacts?q=${tag}`, { waitUntil: 'networkidle' });
  if (phone) {
    const rows = page.locator('tbody tr').filter({ hasText: tag });
    await expect(rows).toHaveCount(2);
    for (const row of await rows.all()) await row.locator('input.row-check').check();
  } else {
    await page.locator('thead input.row-check').check();
  }
  await expect(page.getByTestId('crm-bulk-bar')).toBeVisible();
  await page.getByTestId('bulk-edit').click();
  await page.getByRole('combobox', { name: 'Property to edit' }).selectOption({ label: 'Kickoff' });
  const input = page.locator('.bk-form input.bulk-input');
  await expect(input).toHaveAttribute('type', 'datetime-local');
  return input;
}

test('CRM C9: fecha y hora en la edición en masa, y la barra en los cinco aspectos', async ({ browser, baseURL }) => {
  test.setTimeout(600_000);
  const email = `c9-bulk-${uid()}@crm-c9-e2e.test`;
  const tag = uid();
  const setup = await contextFor(browser, baseURL!, email, false, 'light');
  await ok(setup.request.post('/api/onboarding', { data: { kind: 'full', mode: 'team', name: 'C9 bulk', locale: 'en', apps: ['crm'] } }));
  await setup.request.post('/api/tours', { data: { kind: 'off', off: true } });
  await ok(setup.request.post('/api/crm/custom-fields', { data: { entity: 'contacts', name: 'kickoff_at', label: 'Kickoff', type: 'datetime' } }));
  const ids: string[] = [];
  for (const name of ['One', 'Two']) ids.push((await ok<{ id: string }>(setup.request.post('/api/crm/contacts', { data: { firstName: `${name} ${tag}` } }))).id);

  // Las rutas que usa la prueba ya compiladas (en `next dev` la primera llamada tarda): la masiva responde 400 a un cuerpo vacío.
  expect((await setup.request.post('/api/crm/contacts/bulk', { data: {} })).status()).toBe(400);
  await ok(setup.request.get(`/api/crm/contacts/${ids[0]}`));

  // A 1280: 09:30 en Nueva York se guarda como 14:30 UTC en los dos.
  const page = await setup.newPage();
  const input = await openBulkEdit(page, tag, false);
  await input.fill('2026-12-01T09:30');
  await page.locator('.bk-form').getByRole('button', { name: 'Apply' }).click();
  for (const id of ids) {
    await expect
      .poll(async () => (JSON.parse(((await (await setup.request.get(`/api/crm/contacts/${id}`)).json()) as { contact: { custom: string } }).contact.custom) as { kickoff_at?: string }).kickoff_at, { timeout: 60_000 })
      .toBe('2026-12-01T14:30:00.000Z');
  }
  // Fecha sin la hora: el campo queda a medio escribir y "Aplicar" avisa en vez de borrar el valor en los dos.
  const again = await openBulkEdit(page, tag, false);
  await again.focus();
  await page.keyboard.type('12022026');
  await expect.poll(() => again.evaluate((el: HTMLInputElement) => el.validity.badInput)).toBe(true);
  await page.locator('.bk-form').getByRole('button', { name: 'Apply' }).click();
  await expect(page.locator('.bk-form [role="alert"]')).toBeVisible();
  for (const id of ids) {
    const custom = ((await (await setup.request.get(`/api/crm/contacts/${id}`)).json()) as { contact: { custom: string } }).contact.custom;
    expect((JSON.parse(custom) as { kickoff_at?: string }).kickoff_at).toBe('2026-12-01T14:30:00.000Z');
  }
  await setup.close();

  const combos: Array<{ look: (typeof LOOKS)[number]; theme: 'light' | 'dark'; phone: boolean }> = [
    { look: 'current', theme: 'light', phone: false },
    { look: 'current', theme: 'dark', phone: false },
    ...LOOKS.map((look, i) => ({ look, theme: i % 2 ? ('dark' as const) : ('light' as const), phone: true })),
  ];
  const errors: string[] = [];
  for (const { look, theme, phone } of combos) {
    const ctx = await contextFor(browser, baseURL!, email, phone, theme);
    try {
      await ok(ctx.request.put('/api/profile/look', { data: { look } }));
      const p = await ctx.newPage();
      p.on('pageerror', (e) => errors.push(`${p.url()} pageerror ${e.message}`));
      p.on('response', (r) => {
        if (r.status() >= 500) errors.push(`${r.status()} ${r.url()}`);
      });
      await openBulkEdit(p, tag, phone);
      await settle(p);
      await expect(p.locator('html')).toHaveAttribute('data-look', look);
      await check(p, `crm c9 bulk datetime ${look} ${theme} ${phone ? 390 : 1280}`, { tap: phone });
    } finally {
      await ctx.close();
    }
  }
  expect(errors, errors.join('\n')).toEqual([]);
});
