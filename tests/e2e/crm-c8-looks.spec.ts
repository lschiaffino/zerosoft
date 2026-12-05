import { expect, test, type Browser, type Page } from '@playwright/test';
import { PHONE, check, setTheme, settle } from './responsive-audit';

/**
 * CRM C8 en los cinco aspectos: la ficha del contacto con las propiedades de
 * fábrica nuevas (celular, LinkedIn, zona horaria, tarjeta Dirección) y las
 * propiedades propias de varias líneas y de fecha y hora, y Ajustes › Datos
 * (nombres propios, opciones y propiedades propias, en vivo). En el aspecto
 * por defecto a 1280, claro y oscuro, y en los cinco a 390 (claro y oscuro
 * alternados): sin scroll lateral, sin nada fuera de pantalla, sin errores del
 * servidor. Un workspace propio; datos inventados.
 */

const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;
const uid = () => Math.random().toString(36).slice(2, 8);

async function ok<T>(res: Promise<import('@playwright/test').APIResponse>): Promise<T> {
  const r = await res;
  expect(r.ok(), `${r.url()} → ${r.status()} ${await r.text().catch(() => '')}`).toBe(true);
  return (await r.json()) as T;
}

async function contextFor(browser: Browser, baseURL: string, email: string, phone: boolean, theme: 'light' | 'dark') {
  const ctx = await browser.newContext({ baseURL, viewport: phone ? PHONE : { width: 1280, height: 860 }, ...(phone ? { hasTouch: true, isMobile: true } : {}) });
  await ctx.addCookies([{ name: 'zs_e2e_as', value: email, url: baseURL }]);
  await setTheme(ctx, baseURL, theme);
  return ctx;
}

async function propsVisible(page: Page) {
  for (const prop of ['mobilePhone', 'linkedinUrl', 'timeZone', 'streetAddress', 'state', 'postalCode', 'custom.kickoff_at', 'custom.notes_long']) {
    await expect(page.locator(`[data-prop="${prop}"]`).first()).toBeVisible();
  }
  // El nombre propio de la propiedad de fábrica.
  await expect(page.locator('[data-prop="lifecycleStage"] .prop-label').first()).toContainText('Customer stage');
}

test('CRM C8: ficha y Ajustes › Datos en los cinco aspectos, claro y oscuro, 1280 y 390', async ({ browser, baseURL }) => {
  test.setTimeout(600_000);
  const email = `c8-looks-${uid()}@crm-c8-e2e.test`;
  const setup = await contextFor(browser, baseURL!, email, false, 'light');
  await ok(setup.request.post('/api/onboarding', { data: { kind: 'full', mode: 'team', name: 'C8 looks', locale: 'en', apps: ['crm'] } }));
  await setup.request.post('/api/tours', { data: { kind: 'off', off: true } });
  await ok(setup.request.post('/api/crm/custom-fields', { data: { entity: 'contacts', name: 'notes_long', label: 'Long notes', type: 'textarea' } }));
  await ok(setup.request.post('/api/crm/custom-fields', { data: { entity: 'contacts', name: 'kickoff_at', label: 'Kickoff', type: 'datetime' } }));
  await ok(setup.request.post('/api/crm/property-labels', { data: { entity: 'contacts', property: 'lifecycleStage', label: 'Customer stage' } }));
  const contact = await ok<{ id: string }>(
    setup.request.post('/api/crm/contacts', {
      data: {
        firstName: 'Looks',
        lastName: uid(),
        mobilePhone: '+1 212 555 0101',
        linkedinUrl: 'https://www.linkedin.com/in/example-profile-with-a-long-handle',
        timeZone: 'America/New_York',
        streetAddress: '742 Evergreen Terrace, Apartment 12B, North Building',
        state: 'Oregon',
        postalCode: '97475',
        custom: { notes_long: 'First line of a long note\nSecond line that keeps going on and on', kickoff_at: '2026-12-01T14:30:00.000Z' },
      },
    }),
  );
  await setup.close();

  const pages = [`/en/app/crm/contacts/${contact.id}?tab=properties`, '/en/app/crm/settings?tab=data'];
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
      const page = await ctx.newPage();
      page.on('pageerror', (e) => errors.push(`${page.url()} pageerror ${e.message}`));
      page.on('response', (r) => {
        if (r.status() >= 500) errors.push(`${r.status()} ${r.url()}`);
      });
      for (const url of pages) {
        await page.goto(url, { waitUntil: 'domcontentloaded' });
        await settle(page);
        await expect(page.locator('html')).toHaveAttribute('data-look', look);
        if (url.includes('/contacts/')) await propsVisible(page);
        else await expect(page.getByTestId('label-contacts-lifecycleStage').locator('input')).toHaveValue('Customer stage');
        await check(page, `crm c8 ${look} ${theme} ${phone ? 390 : 1280} ${url}`, { tap: phone });
      }
    } finally {
      await ctx.close();
    }
  }
  expect(errors, errors.join('\n')).toEqual([]);
});
