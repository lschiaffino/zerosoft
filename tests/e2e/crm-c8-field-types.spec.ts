import { expect, test, type Browser, type Page } from '@playwright/test';

/**
 * CRM C8: propiedades propias de texto de varias líneas y de fecha con hora.
 * Se crean en Ajustes › Datos (la lista de tipos las ofrece) y en la ficha del
 * contacto se editan: varias líneas quedan con sus saltos y la fecha con hora
 * se guarda como instante en UTC. Un workspace propio. A 1280 y a 390, sin
 * scroll lateral. Datos inventados.
 */
const uid = () => Math.random().toString(36).slice(2, 8);

async function ok<T>(res: Promise<import('@playwright/test').APIResponse>): Promise<T> {
  const r = await res;
  expect(r.ok(), await r.text()).toBe(true);
  return (await r.json()) as T;
}

async function ownWorkspace(browser: Browser) {
  const baseURL = test.info().project.use.baseURL as string;
  const ctx = await browser.newContext({ baseURL, viewport: { width: 1280, height: 900 }, timezoneId: 'America/New_York' });
  await ctx.addCookies([{ name: 'zs_e2e_as', value: `c8-types-${uid()}@crm-c8-e2e.test`, url: baseURL }]);
  await ok(ctx.request.post('/api/onboarding', { data: { kind: 'full', mode: 'team', name: 'C8 types', locale: 'en', apps: ['crm'] } }));
  await ctx.request.post('/api/tours', { data: { kind: 'off', off: true } });
  return ctx;
}

async function noSideScroll(page: Page) {
  const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(over, 'sin scroll lateral').toBeLessThanOrEqual(0);
}

for (const width of [1280, 390]) {
  test(`texto de varias líneas y fecha con hora en una propiedad propia (${width})`, async ({ browser }) => {
    test.setTimeout(180_000);
    const ctx = await ownWorkspace(browser);
    try {
      const page = await ctx.newPage();
      await page.setViewportSize({ width, height: width < 500 ? 844 : 900 });

      // Ajustes › Datos ofrece los dos tipos nuevos.
      await page.goto('/en/app/crm/settings?tab=data', { waitUntil: 'networkidle' });
      const typeOptions = await page.locator('select option[value="textarea"], select option[value="datetime"]').allTextContents();
      expect(typeOptions).toEqual(expect.arrayContaining(['Multi-line text', 'Date and time']));
      await noSideScroll(page);

      await ok(ctx.request.post('/api/crm/custom-fields', { data: { entity: 'contacts', name: 'notes_long', label: 'Long notes', type: 'textarea' } }));
      await ok(ctx.request.post('/api/crm/custom-fields', { data: { entity: 'contacts', name: 'kickoff_at', label: 'Kickoff', type: 'datetime' } }));
      const contact = await ok<{ id: string }>(ctx.request.post('/api/crm/contacts', { data: { firstName: 'Types', lastName: uid() } }));
      await page.goto(`/en/app/crm/contacts/${contact.id}?tab=properties`, { waitUntil: 'networkidle' });

      // Varias líneas.
      const notes = page.locator('[data-prop="custom.notes_long"]').first();
      await notes.locator('.prop-btn').first().click();
      const area = notes.locator('textarea');
      await area.fill('First line\nSecond line');
      await area.blur();
      await expect.poll(async () => ((await (await ctx.request.get(`/api/crm/contacts/${contact.id}`)).json()) as { contact: { custom: string } }).contact.custom).toContain('First line\\nSecond line');

      // Fecha con hora: se edita en la hora local (Nueva York) y se guarda en UTC.
      const kickoff = page.locator('[data-prop="custom.kickoff_at"]').first();
      await kickoff.locator('.prop-btn').first().click();
      const input = kickoff.locator('input[type="datetime-local"]');
      await input.fill('2026-12-01T09:30');
      await input.press('Enter');
      await expect
        .poll(async () => (JSON.parse(((await (await ctx.request.get(`/api/crm/contacts/${contact.id}`)).json()) as { contact: { custom: string } }).contact.custom) as { kickoff_at?: string }).kickoff_at)
        .toBe('2026-12-01T14:30:00.000Z');
      await noSideScroll(page);
    } finally {
      await ctx.close();
    }
  });
}
