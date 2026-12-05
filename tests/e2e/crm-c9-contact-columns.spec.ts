import { expect, test, type Browser } from '@playwright/test';
import { PHONE, check, setTheme, settle } from './responsive-audit';

/**
 * CRM C9: el celular, la dirección, la provincia, el código postal, la zona
 * horaria y LinkedIn como columnas de la tabla de contactos. Se prenden por la
 * vista (?cols=), se editan en la celda, se ordenan, y la tabla pasa la
 * auditoría en el aspecto por defecto a 1280 (claro y oscuro) y en los cinco a
 * 390 (claro y oscuro alternados). Un workspace propio; datos inventados.
 */
const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;
const uid = () => Math.random().toString(36).slice(2, 8);
const COLS = 'name,mobilePhone,streetAddress,state,postalCode,timeZone,linkedinUrl';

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

test('CRM C9: columnas de las propiedades de contacto, editar, ordenar y en los cinco aspectos', async ({ browser, baseURL }) => {
  test.setTimeout(600_000);
  const email = `c9-cols-${uid()}@crm-c9-e2e.test`;
  const tag = uid();
  const setup = await contextFor(browser, baseURL!, email, false, 'light');
  await ok(setup.request.post('/api/onboarding', { data: { kind: 'full', mode: 'team', name: 'C9 columns', locale: 'en', apps: ['crm'] } }));
  await setup.request.post('/api/tours', { data: { kind: 'off', off: true } });
  const one = await ok<{ id: string }>(
    setup.request.post('/api/crm/contacts', {
      data: { firstName: `Zed ${tag}`, mobilePhone: '+1 212 555 0101', streetAddress: '742 Evergreen Terrace', state: 'Oregon', postalCode: '97475', timeZone: 'America/New_York', linkedinUrl: 'https://www.linkedin.com/in/example' },
    }),
  );
  await ok(setup.request.post('/api/crm/contacts', { data: { firstName: `Amy ${tag}`, state: 'Alabama' } }));
  const url = `/en/app/crm/contacts?q=${tag}&cols=${COLS}`;
  // La ruta del registro (la que guarda la celda) ya compilada: en `next dev` la primera vez tarda.
  await ok(setup.request.get(`/api/crm/contacts/${one.id}`));

  // A 1280: las columnas, editar la provincia en la celda y ordenar por provincia.
  const page = await setup.newPage();
  await page.goto(url, { waitUntil: 'networkidle' });
  for (const id of ['mobilePhone', 'streetAddress', 'state', 'postalCode', 'timeZone', 'linkedinUrl']) await expect(page.locator(`th[data-col="${id}"]`)).toBeVisible();
  const row = page.locator('tr', { hasText: `Zed ${tag}` });
  await expect(row).toContainText('742 Evergreen Terrace');
  await expect(row).toContainText('America/New York');
  await row.locator('td', { hasText: 'Oregon' }).getByText('Oregon').click();
  const input = row.getByRole('textbox', { name: 'state' });
  await input.fill('Washington');
  await input.press('Enter');
  await expect
    .poll(async () => ((await (await setup.request.get(`/api/crm/contacts/${one.id}`)).json()) as { contact: { state: string } }).contact.state, { timeout: 60_000 })
    .toBe('Washington');
  await page.goto(`${url}&sort=state_desc`, { waitUntil: 'networkidle' });
  await expect(page.locator('tbody tr').first()).toContainText(`Zed ${tag}`);
  await page.goto(`${url}&sort=state`, { waitUntil: 'networkidle' });
  await expect(page.locator('tbody tr').first()).toContainText(`Amy ${tag}`);
  // El menú "Ordenar por" muestra el mismo orden (en el teléfono es el único camino).
  await expect(page.locator('select.filter-sort')).toHaveValue('state');
  await page.locator('select.filter-sort').selectOption('state_desc');
  await expect(page).toHaveURL(/sort=state_desc/);
  await expect(page.locator('tbody tr').first()).toContainText(`Zed ${tag}`);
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
      await expect(p.getByText(`Zed ${tag}`).first()).toBeVisible();
      await check(p, `crm c9 columns ${look} ${theme} ${phone ? 390 : 1280}`, { tap: phone });
    } finally {
      await ctx.close();
    }
  }
  expect(errors, errors.join('\n')).toEqual([]);
});
