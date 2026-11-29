import { expect, test, type Browser, type Page } from '@playwright/test';

/**
 * CRM C8: celular, dirección, provincia o estado, código postal, zona horaria y
 * LinkedIn como propiedades de fábrica del contacto: se ven en la ficha (tarjeta
 * Dirección) y la zona horaria se elige de la lista y se guarda. Un workspace
 * propio. A 1280 y a 390, sin scroll lateral. Datos inventados.
 */
const uid = () => Math.random().toString(36).slice(2, 8);

async function ok<T>(res: Promise<import('@playwright/test').APIResponse>): Promise<T> {
  const r = await res;
  expect(r.ok(), await r.text()).toBe(true);
  return (await r.json()) as T;
}

async function ownWorkspace(browser: Browser) {
  const baseURL = test.info().project.use.baseURL as string;
  const ctx = await browser.newContext({ baseURL, viewport: { width: 1280, height: 900 } });
  await ctx.addCookies([{ name: 'zs_e2e_as', value: `c8-props-${uid()}@crm-c8-e2e.test`, url: baseURL }]);
  await ok(ctx.request.post('/api/onboarding', { data: { kind: 'full', mode: 'team', name: 'C8 props', locale: 'en', apps: ['crm'] } }));
  await ctx.request.post('/api/tours', { data: { kind: 'off', off: true } });
  return ctx;
}

async function noSideScroll(page: Page) {
  const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(over, 'sin scroll lateral').toBeLessThanOrEqual(0);
}

for (const width of [1280, 390]) {
  test(`propiedades de dirección y zona horaria en la ficha del contacto (${width})`, async ({ browser }) => {
    test.setTimeout(180_000);
    const ctx = await ownWorkspace(browser);
    try {
      const page = await ctx.newPage();
      await page.setViewportSize({ width, height: width < 500 ? 844 : 900 });
      const contact = await ok<{ id: string }>(
        ctx.request.post('/api/crm/contacts', {
          data: {
            firstName: 'Dir',
            lastName: uid(),
            mobilePhone: '+1 212 555 0101',
            streetAddress: '742 Evergreen Terrace',
            state: 'Oregon',
            postalCode: '97475',
            linkedinUrl: 'https://www.linkedin.com/in/example',
          },
        }),
      );
      await page.goto(`/en/app/crm/contacts/${contact.id}?tab=properties`, { waitUntil: 'networkidle' });
      for (const [prop, text] of [
        ['mobilePhone', '212'],
        ['streetAddress', '742 Evergreen Terrace'],
        ['state', 'Oregon'],
        ['postalCode', '97475'],
        ['linkedinUrl', 'linkedin.com/in/example'],
      ] as const) {
        await expect(page.locator(`[data-prop="${prop}"]`).first()).toContainText(text);
      }
      await noSideScroll(page);

      // Zona horaria: se elige de la lista y se guarda con su nombre IANA.
      await page.locator('[data-prop="timeZone"] .prop-btn').first().click();
      const select = page.locator('[data-prop="timeZone"] select');
      await select.selectOption('America/New_York');
      await expect(page.locator('[data-prop="timeZone"] .prop-btn').first()).toContainText('America/New York');
      await expect
        .poll(async () => ((await (await ctx.request.get(`/api/crm/contacts/${contact.id}`)).json()) as { contact: { time_zone: string } }).contact.time_zone)
        .toBe('America/New_York');
      await noSideScroll(page);
    } finally {
      await ctx.close();
    }
  });
}
