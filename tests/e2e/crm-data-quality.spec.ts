import { expect, test, type Browser } from '@playwright/test';
import { PHONE, check, setTheme, settle } from './responsive-audit';
import { waitForHydrated } from './helpers/hydration';

/**
 * CRM › Calidad de datos (lib/crm-data-quality.ts): un admin llega desde
 * Ajustes › Datos, ve los problemas de formato de sus contactos, corrige uno y
 * después todos los de un tipo; ve los de sus deals (fecha de cierre pasada, sin
 * asociaciones) y de sus propiedades propias (una opción que ya no existe,
 * espacios de más), corrige una propia y va a la ficha del deal; mira las
 * propiedades sin uso y los imports.
 * Después la página en los cinco aspectos: el aspecto por defecto a 1280 en
 * claro y oscuro, y los cinco a 390 (claro y oscuro alternados), sin scroll
 * lateral ni nada fuera de pantalla. Un workspace propio; datos inventados.
 */

const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;
const uid = () => Math.random().toString(36).slice(2, 8);
// Capturas: LOOKS_SHOTS local; en CI quedan en e2e-results/shots (artefacto e2e-results del job).
const SHOTS = process.env.LOOKS_SHOTS || (process.env.CI ? 'e2e-results/shots' : '');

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

test('calidad de datos: desde Ajustes, corregir uno y todos, propiedades e imports; cinco aspectos a 1280 y 390', async ({ browser, baseURL }) => {
  test.setTimeout(480_000);
  const tag = uid();
  const email = `dq-${tag}@crm-dq-e2e.test`;
  const setup = await contextFor(browser, baseURL!, email, false, 'light');
  await ok(setup.request.post('/api/onboarding', { data: { kind: 'full', mode: 'team', name: 'Data quality', locale: 'en', apps: ['crm'] } }));
  await setup.request.post('/api/tours', { data: { kind: 'off', off: true } });
  await ok(setup.request.post('/api/crm/custom-fields', { data: { entity: 'contacts', name: 'shoe_size', label: 'Shoe size', type: 'number' } }));
  type Contact = { id: string };
  const lucia = await ok<Contact>(setup.request.post('/api/crm/contacts', { data: { firstName: 'lucía', lastName: 'romero', email: `Lucia.${tag}@Example.test` } }));
  const pedro = await ok<Contact>(setup.request.post('/api/crm/contacts', { data: { firstName: 'PEDRO', lastName: 'Ruiz', email: `pedro.${tag}@example.test` } }));
  // Un teléfono sin código de país, con el país cargado: la corrección lo pasa a internacional.
  const ana = await ok<Contact>(
    setup.request.post('/api/crm/contacts', { data: { firstName: 'Ana', lastName: 'Paz', email: `ana.${tag}@example.test`, phone: '011 4555-1234', country: 'Argentina' } }),
  );

  const page = await setup.newPage();
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(`pageerror ${e.message}`));
  page.on('response', (r) => {
    if (r.status() >= 500) errors.push(`${r.status()} ${r.url()}`);
  });

  // Desde Ajustes › Datos.
  await page.goto('/en/app/crm/settings?tab=data', { waitUntil: 'domcontentloaded' });
  await page.getByTestId('crm-dq-settings-link').click();
  await expect(page).toHaveURL(/\/app\/crm\/data-quality$/, { timeout: 60_000 });
  await expect(page.getByTestId('crm-dq-summary')).toBeVisible();
  await expect(page.getByTestId('crm-dq-tab-formatting')).toHaveAttribute('aria-current', 'page');

  const kinds = page.getByTestId('crm-dq-kind');
  await expect(kinds.and(page.locator('[data-kind="capitalization"]'))).toBeVisible();
  await expect(kinds.and(page.locator('[data-kind="email_case"]'))).toBeVisible();

  // Mayúsculas: el primero de la lista marcado, con su sugerencia.
  await kinds.and(page.locator('[data-kind="capitalization"]')).getByTestId('crm-dq-kind-link').click();
  await expect(page).toHaveURL(/kind=capitalization/);
  const issue = (id: string, field: string) => page.locator(`[data-testid="crm-dq-issue"][data-id="${id}"][data-field="${field}"]`);
  await expect(issue(lucia.id, 'first_name').getByTestId('crm-dq-suggestion')).toHaveText('Lucía');
  await expect(issue(pedro.id, 'first_name').getByTestId('crm-dq-suggestion')).toHaveText('Pedro');

  // Corregir uno.
  await issue(lucia.id, 'first_name').getByTestId('crm-dq-fix').click();
  await expect(issue(lucia.id, 'first_name')).toHaveCount(0);
  await expect(issue(lucia.id, 'last_name')).toBeVisible();

  // Corregir todos los del tipo: la fila del tipo se va.
  await kinds.and(page.locator('[data-kind="capitalization"]')).getByTestId('crm-dq-fix-all').click();
  await expect(kinds.and(page.locator('[data-kind="capitalization"]'))).toHaveCount(0);
  // Teléfono sin código de país: la sugerencia suma +54 y saca el 0.
  await kinds.and(page.locator('[data-kind="phone_format"]')).getByTestId('crm-dq-kind-link').click();
  await expect(page).toHaveURL(/kind=phone_format/);
  await expect(issue(ana.id, 'phone').getByTestId('crm-dq-suggestion')).toHaveText('+54 1145551234');
  await issue(ana.id, 'phone').getByTestId('crm-dq-fix').click();
  await expect(kinds.and(page.locator('[data-kind="phone_format"]'))).toHaveCount(0);
  await kinds.and(page.locator('[data-kind="email_case"]')).getByTestId('crm-dq-fix-all').click();
  await expect(page.getByTestId('crm-dq-kinds')).toHaveCount(0);

  const saved = await ok<{ contact?: { first_name: string; last_name: string; email: string } } & { first_name?: string; last_name?: string; email?: string }>(
    setup.request.get(`/api/crm/contacts/${lucia.id}`),
  );
  const row = saved.contact ?? saved;
  expect([row.first_name, row.last_name, row.email]).toEqual(['Lucía', 'Romero', `lucia.${tag}@example.test`]);
  const anaSaved = await ok<{ contact?: { phone: string }; phone?: string }>(setup.request.get(`/api/crm/contacts/${ana.id}`));
  expect((anaSaved.contact ?? anaSaved).phone).toBe('+54 1145551234');

  // Propiedades: la que nadie completó figura sin uso.
  await page.getByTestId('crm-dq-tab-properties').click();
  await expect(page.getByTestId('crm-dq-tab-properties')).toHaveAttribute('aria-current', 'page');
  await expect(page.locator('[data-testid="crm-dq-property"][data-name="shoe_size"]')).toHaveAttribute('data-state', 'unused');

  // Deals y propiedades propias: un deal abierto con la fecha de cierre pasada y sin contactos ni
  // empresas, un número de orden con espacios de más y una opción que se sacó de la lista.
  // Un workspace nuevo no trae pipeline: se crea uno con una etapa abierta.
  const pipe = await ok<{ id: string }>(setup.request.post('/api/crm/pipelines', { data: { name: `Sales ${tag}` } }));
  const stage = await ok<{ id: string }>(setup.request.post(`/api/crm/pipelines/${pipe.id}/stages`, { data: { name: 'Demo' } }));
  const tier = await ok<{ id: string }>(setup.request.post('/api/crm/custom-fields', { data: { entity: 'deals', name: 'tier', label: 'Tier', type: 'select', options: ['Gold', 'Bronze'] } }));
  await ok(setup.request.post('/api/crm/custom-fields', { data: { entity: 'deals', name: 'po_number', label: 'PO number', type: 'text' } }));
  // Una fecha fija de hace años: pasada sea la hora que sea.
  const deal = await ok<{ id: string }>(
    setup.request.post('/api/crm/deals', { data: { name: `Renewal ${tag}`, pipelineId: pipe.id, stageId: stage.id, closeDate: '2020-01-15', custom: { tier: 'Bronze', po_number: 'PO  4471' } } }),
  );
  await ok(setup.request.patch(`/api/crm/custom-fields/${tier.id}`, { data: { options: ['Gold', 'Silver'] } }));

  await page.getByTestId('crm-dq-tab-formatting').click();
  await expect(page.getByTestId('crm-dq-tab-formatting')).toHaveAttribute('aria-current', 'page');
  for (const k of ['deal_close_past', 'deal_no_association', 'option_invalid', 'whitespace']) await expect(kinds.and(page.locator(`[data-kind="${k}"]`)), k).toBeVisible();
  // Lo que se corrige a mano no tiene "Corregir todos" y lleva a la ficha del deal.
  await expect(kinds.and(page.locator('[data-kind="deal_close_past"]')).getByTestId('crm-dq-fix-all')).toHaveCount(0);
  await kinds.and(page.locator('[data-kind="option_invalid"]')).getByTestId('crm-dq-kind-link').click();
  await expect(page).toHaveURL(/kind=option_invalid/);
  await expect(issue(deal.id, 'custom.tier').getByTestId('crm-dq-current')).toHaveText('Bronze');
  // La propiedad propia con espacios de más se corrige de a una y el resto de las propias queda igual.
  await kinds.and(page.locator('[data-kind="whitespace"]')).getByTestId('crm-dq-kind-link').click();
  await expect(page).toHaveURL(/kind=whitespace/);
  await expect(issue(deal.id, 'custom.po_number').getByTestId('crm-dq-suggestion')).toHaveText('PO 4471');
  await issue(deal.id, 'custom.po_number').getByTestId('crm-dq-fix').click();
  await expect(kinds.and(page.locator('[data-kind="whitespace"]'))).toHaveCount(0);
  const dealSaved = await ok<{ deal?: { custom: string | Record<string, unknown> }; custom?: string | Record<string, unknown> }>(setup.request.get(`/api/crm/deals/${deal.id}`));
  const rawCustom = (dealSaved.deal ?? dealSaved).custom;
  expect(typeof rawCustom === 'string' ? JSON.parse(rawCustom) : rawCustom).toMatchObject({ tier: 'Bronze', po_number: 'PO 4471' });
  // Fecha pasada: el link lleva a la ficha del deal.
  await kinds.and(page.locator('[data-kind="deal_close_past"]')).getByTestId('crm-dq-kind-link').click();
  await expect(page).toHaveURL(/kind=deal_close_past/);
  await expect(issue(deal.id, 'close_date').getByTestId('crm-dq-current')).toHaveText('2020-01-15');
  await issue(deal.id, 'close_date').getByTestId('crm-dq-edit').click();
  await expect(page).toHaveURL(new RegExp(`/app/crm/deals/${deal.id}`), { timeout: 60_000 });
  await page.goto('/en/app/crm/data-quality', { waitUntil: 'domcontentloaded' });

  // Imports: sin imports con errores, el vacío lleva al historial.
  await page.getByTestId('crm-dq-tab-imports').click();
  await expect(page.getByTestId('crm-dq-tab-imports')).toHaveAttribute('aria-current', 'page');
  await expect(page.getByTestId('crm-dq-imports')).toHaveCount(0);
  await page.close();

  // Para las capturas: un problema de cada tipo que se corrige solo, con valores largos.
  await ok(setup.request.post('/api/crm/contacts', { data: { firstName: 'maría josefina de los ángeles', lastName: 'FERNÁNDEZ-ITURRASPE', email: `Maria.Josefina.De.Los.Angeles.${tag}@Una-Empresa-Con-Nombre-Largo.example` } }));
  await ok(
    setup.request.post('/api/crm/contacts', {
      data: { firstName: 'Bea', lastName: 'Sol', email: `bea.${tag}@example.test`, phone: '(11) 91234-5678 ext. 123456', country: 'Brasil' },
    }),
  );
  await setup.close();

  const combos: Array<{ look: (typeof LOOKS)[number]; theme: 'light' | 'dark'; phone: boolean }> = [
    { look: 'current', theme: 'light', phone: false },
    { look: 'current', theme: 'dark', phone: false },
    ...LOOKS.map((look, i) => ({ look, theme: i % 2 ? ('dark' as const) : ('light' as const), phone: true })),
  ];
  const urls = [
    '/en/app/crm/data-quality?kind=capitalization',
    '/en/app/crm/data-quality?kind=phone_format',
    '/en/app/crm/data-quality?kind=option_invalid',
    '/en/app/crm/data-quality?kind=deal_no_association',
    '/en/app/crm/data-quality?tab=properties',
  ];
  for (const { look, theme, phone } of combos) {
    const ctx = await contextFor(browser, baseURL!, email, phone, theme);
    try {
      await ok(ctx.request.put('/api/profile/look', { data: { look } }));
      const p = await ctx.newPage();
      p.on('pageerror', (e) => errors.push(`${p.url()} pageerror ${e.message}`));
      p.on('response', (r) => {
        if (r.status() >= 500) errors.push(`${r.status()} ${r.url()}`);
      });
      for (const url of urls) {
        await p.goto(url, { waitUntil: 'domcontentloaded' });
        await settle(p);
        await expect(p.locator('html')).toHaveAttribute('data-look', look);
        if (url.includes('kind=')) {
          await expect(p.getByTestId('crm-dq-issue').first()).toBeVisible();
          // La fila marcada se ve pareja: su primera celda sin un fondo propio (a 390 era el de la columna fija
          // de ui.css, una banda de otro color, más fuerte sobre el vidrio de Líquido).
          const marked = p.locator('[data-testid="crm-dq-kind"][aria-current="true"]');
          if (phone) {
            await expect(marked).toHaveCount(1);
            const bg = await marked.locator('td').first().evaluate((el) => getComputedStyle(el).backgroundColor);
            expect(bg, `${look} ${theme}`).toBe('rgba(0, 0, 0, 0)');
          }
        }
        else await expect(p.getByTestId('crm-dq-properties')).toBeVisible();
        await check(p, `crm data quality ${look} ${theme} ${phone ? 390 : 1280} ${url}`, { tap: phone });
        const shot = url.match(/kind=(phone_format|option_invalid|deal_no_association)/)?.[1];
        if (SHOTS && shot) await p.screenshot({ path: `${SHOTS}/crm-dq-${shot.replace(/_/g, '-')}-${look}-${theme}-${phone ? 390 : 1280}.png`, fullPage: true });
      }
    } finally {
      await ctx.close();
    }
  }
  expect(errors, errors.join('\n')).toEqual([]);
});

/**
 * Avisarme de problemas nuevos: el admin lo prende desde la página (empieza apagado), queda prendido al volver y en
 * Ajustes del CRM › Avisos, donde suma el email; lo apaga con el teclado y se apagan la bandeja y el email.
 * Después el switch en los cinco aspectos: claro a 1280 y oscuro a 390, sin scroll lateral.
 */
test('calidad de datos: avisarme de problemas nuevos, prender y apagar, y en los cinco aspectos', async ({ browser, baseURL }) => {
  test.setTimeout(420_000);
  const email = `dq-alerts-${uid()}@crm-dq-e2e.test`;
  const setup = await contextFor(browser, baseURL!, email, false, 'light');
  await ok(setup.request.post('/api/onboarding', { data: { kind: 'full', mode: 'team', name: 'Data quality alerts', locale: 'en', apps: ['crm'] } }));
  await setup.request.post('/api/tours', { data: { kind: 'off', off: true } });
  type Prefs = { prefs: Record<string, { inbox: boolean; email: boolean }> };
  const read = async () => (await ok<Prefs>(setup.request.get('/api/crm/notify-prefs'))).prefs.dataQuality;
  expect(await read()).toEqual({ inbox: false, email: false });

  const page = await setup.newPage();
  await page.goto('/en/app/crm/data-quality', { waitUntil: 'domcontentloaded' });
  const toggle = page.getByTestId('crm-dq-alerts-toggle');
  await expect(toggle).toBeVisible({ timeout: 60_000 });
  await expect(toggle).toHaveAttribute('role', 'switch');
  await expect(toggle).not.toBeChecked();
  // Antes de hidratar el clic cambia el checkbox pero no llega a guardarse.
  await waitForHydrated(toggle);
  await toggle.check();
  await expect.poll(read, { timeout: 60_000 }).toEqual({ inbox: true, email: false });
  await expect(toggle).toBeEnabled();

  // Al volver sigue prendido, y en Ajustes del CRM › Avisos también; el email se suma desde ahí.
  await page.reload({ waitUntil: 'domcontentloaded' });
  await expect(page.getByTestId('crm-dq-alerts-toggle')).toBeChecked();
  await page.goto('/en/app/crm/settings?tab=notifications', { waitUntil: 'domcontentloaded' });
  await expect(page.getByTestId('crm-notify-dataQuality-inbox')).toBeChecked();
  await waitForHydrated(page.getByTestId('crm-notify-dataQuality-email'));
  await page.getByTestId('crm-notify-dataQuality-email').check();
  await page.locator('[data-setting="crm-notifications"] button[type="submit"]').click();
  await expect.poll(read, { timeout: 60_000 }).toEqual({ inbox: true, email: true });

  // Apagarlo con el teclado apaga los dos canales.
  await page.goto('/en/app/crm/data-quality', { waitUntil: 'domcontentloaded' });
  const again = page.getByTestId('crm-dq-alerts-toggle');
  await expect(again).toBeChecked();
  await waitForHydrated(again);
  await again.focus();
  await page.keyboard.press('Space');
  await expect.poll(read, { timeout: 60_000 }).toEqual({ inbox: false, email: false });
  await expect(again).not.toBeChecked();
  await setup.close();

  const errors: string[] = [];
  for (const [i, look] of LOOKS.entries()) {
    for (const phone of [false, true]) {
      const theme = phone ? 'dark' : 'light';
      const ctx = await contextFor(browser, baseURL!, email, phone, theme);
      try {
        await ok(ctx.request.put('/api/profile/look', { data: { look } }));
        const p = await ctx.newPage();
        p.on('pageerror', (e) => errors.push(`${p.url()} pageerror ${e.message}`));
        await p.goto('/en/app/crm/data-quality', { waitUntil: 'domcontentloaded' });
        await settle(p);
        await expect(p.locator('html')).toHaveAttribute('data-look', look);
        // En la primera vuelta se prende, para ver el switch en los dos estados.
        if (i === 0 && !phone) {
          await waitForHydrated(p.getByTestId('crm-dq-alerts-toggle'));
          await p.getByTestId('crm-dq-alerts-toggle').check();
          await expect(p.getByTestId('crm-dq-alerts-toggle')).toBeEnabled();
        }
        await expect(p.getByTestId('crm-dq-alerts')).toBeVisible();
        await check(p, `crm dq alerts ${look} ${theme} ${phone ? 390 : 1280}`, { tap: phone });
        if (SHOTS) await p.screenshot({ path: `${SHOTS}/crm-dq-alerts-${look}-${theme}-${phone ? 390 : 1280}.png` });
      } finally {
        await ctx.close();
      }
    }
  }
  expect(errors, errors.join('\n')).toEqual([]);
});
