import { expect, test, type Browser } from '@playwright/test';
import { PHONE, check, setTheme, settle } from './responsive-audit';

/**
 * CRM: facturación anual, tipo, dirección, provincia o estado, código postal y
 * zona horaria como propiedades de fábrica de la empresa. Se ven en la ficha
 * (la facturación con la moneda del workspace, la dirección en su tarjeta), el
 * tipo y la zona se eligen de la lista y se guardan, y la ficha pasa la
 * auditoría en el aspecto por defecto a 1280 (claro y oscuro) y en los cinco a
 * 390 (claro y oscuro alternados). Un workspace propio; datos inventados.
 */
const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;
const uid = () => Math.random().toString(36).slice(2, 8);

async function ok<T>(res: Promise<import('@playwright/test').APIResponse>): Promise<T> {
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

test('CRM: propiedades de fábrica de la empresa en la ficha, editar tipo y zona, y en los cinco aspectos', async ({ browser, baseURL }) => {
  test.setTimeout(600_000);
  const email = `co-props-${uid()}@crm-co-props-e2e.test`;
  const setup = await contextFor(browser, baseURL!, email, false, 'light');
  await ok(setup.request.post('/api/onboarding', { data: { kind: 'full', mode: 'team', name: 'Company props', locale: 'en', apps: ['crm'] } }));
  await setup.request.post('/api/tours', { data: { kind: 'off', off: true } });
  const company = await ok<{ id: string }>(
    setup.request.post('/api/crm/companies', {
      data: {
        name: `Andes Parts ${uid()}`,
        annualRevenue: 5400000,
        companyType: 'prospect',
        streetAddress: '742 Evergreen Terrace',
        city: 'Springfield',
        state: 'Oregon',
        postalCode: '97475',
      },
    }),
  );
  const url = `/en/app/crm/companies/${company.id}?tab=properties`;
  const read = async () => ((await (await setup.request.get(`/api/crm/companies/${company.id}`)).json()) as { company: Record<string, unknown> }).company;
  await read();

  const page = await setup.newPage();
  await page.goto(url, { waitUntil: 'networkidle' });
  for (const [prop, text] of [
    ['streetAddress', '742 Evergreen Terrace'],
    ['state', 'Oregon'],
    ['postalCode', '97475'],
    ['annualRevenue', '5,400,000'],
  ] as const) {
    await expect(page.locator(`[data-prop="${prop}"]`).first()).toContainText(text);
  }
  // La dirección va en su tarjeta, con la ciudad.
  const address = page.locator('[data-card="company.address"]').first();
  await expect(address.locator('[data-prop="city"]')).toContainText('Springfield');
  await expect(address.locator('[data-prop="streetAddress"]')).toContainText('742 Evergreen Terrace');

  // Tipo: se elige de la lista y se guarda con su clave.
  await page.locator('[data-prop="companyType"] .prop-btn').first().click();
  await page.locator('[data-prop="companyType"] select').selectOption('partner');
  await expect.poll(async () => (await read()).company_type, { timeout: 60_000 }).toBe('partner');

  // Zona horaria: de la lista, con su nombre IANA.
  await page.locator('[data-prop="timeZone"] .prop-btn').first().click();
  await page.locator('[data-prop="timeZone"] select').selectOption('America/New_York');
  await expect(page.locator('[data-prop="timeZone"] .prop-btn').first()).toContainText('America/New York');
  await expect.poll(async () => (await read()).time_zone, { timeout: 60_000 }).toBe('America/New_York');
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
      await p.goto(url, { waitUntil: 'domcontentloaded' });
      await settle(p);
      await expect(p.locator('html')).toHaveAttribute('data-look', look);
      await expect(p.locator('[data-prop="streetAddress"]').first()).toContainText('742 Evergreen Terrace');
      await check(p, `crm company props ${look} ${theme} ${phone ? 390 : 1280}`, { tap: phone });
    } finally {
      await ctx.close();
    }
  }
  expect(errors, errors.join('\n')).toEqual([]);
});
