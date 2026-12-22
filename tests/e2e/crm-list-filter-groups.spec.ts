import { expect, test, type APIResponse, type Browser } from '@playwright/test';
import { PHONE, check, setTheme, settle } from './responsive-audit';

/**
 * CRM: grupos de filtros anidados en una lista dinámica de contactos (como los grupos de
 * los segmentos de HubSpot). Sobre una lista con una regla, se agrega un grupo con dos
 * reglas unidas con O ("email contiene X y (lifecycle cliente o nombre contiene Vip)"), se
 * guarda, el resumen muestra el grupo y la lista tiene a los dos contactos que lo cumplen.
 * Se agrega y se quita otro grupo. Después el editor en los cinco aspectos, claro y
 * oscuro, a 1280 y 390, sin scroll lateral. Workspace propio; datos inventados.
 */

const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;
const NAV = { timeout: 90_000 };
const SHOTS = process.env.LOOKS_SHOTS || (process.env.CI ? 'test-results/list-groups-shots' : '');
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

type ListDetail = { memberCount: number; members: Array<{ email: string }>; list: { filter: string } };

test('lista dinámica con un grupo de filtros anidado: editor, guardado, miembros; cinco aspectos', async ({ browser, baseURL }) => {
  test.setTimeout(600_000);
  const tag = uid();
  const email = `listgroups-${tag}@crm-listgroups-e2e.test`;
  const ctx = await contextFor(browser, baseURL!, email, false, 'light');
  await ok(ctx.request.post('/api/onboarding', { data: { kind: 'full', mode: 'team', name: 'Groups', locale: 'en', apps: ['crm'] } }));
  await ctx.request.post('/api/tours', { data: { kind: 'off', off: true } });
  const mk = (data: Record<string, unknown>) => ok(ctx.request.post('/api/crm/contacts', { data }));
  await mk({ firstName: 'Ana', email: `a-${tag}@grp.test`, lifecycleStage: 'customer' });
  await mk({ firstName: 'Vip', lastName: 'Uno', email: `b-${tag}@grp.test`, lifecycleStage: 'lead' });
  await mk({ firstName: 'Otro', email: `c-${tag}@grp.test`, lifecycleStage: 'lead' });
  const list = await ok<{ id: string }>(
    ctx.request.post('/api/crm/lists', { data: { name: `Groups ${tag}`, kind: 'dynamic', filter: { filters: [{ f: 'email', o: 'contains', v: tag }] } } }),
  );
  const errors: string[] = [];
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(`pageerror ${e.message}`));

  await page.goto(`/en/app/crm/lists/${list.id}`);
  await page.getByTestId('list-filter-summary').getByRole('button').click(NAV);
  await page.getByTestId('list-filter-add-group').click();
  const group = page.getByTestId('list-filter-group');
  await expect(group).toHaveCount(1);
  // Arriba ya hay dos ítems (la regla y el grupo): aparece cómo unirlos, en Y.
  await expect(page.getByTestId('list-rules-match')).toHaveValue('all');
  const rules = group.getByTestId('list-group-rules');
  await rules.getByTestId('list-group-add-rule').click();
  await rules.getByTestId('list-group-add-rule').click();
  const props = rules.getByRole('combobox', { name: 'Property' });
  await expect(props).toHaveCount(2);
  await props.nth(0).selectOption('lifecycle');
  await rules.getByRole('combobox', { name: 'Value' }).first().selectOption('customer');
  await props.nth(1).selectOption('name');
  await rules.getByRole('textbox', { name: 'Value' }).fill('Vip');
  // Un grupo nuevo arranca en O.
  await expect(group.getByTestId('list-group-match')).toHaveValue('any');
  // Otro grupo se agrega y se quita.
  await page.getByTestId('list-filter-add-group').click();
  await expect(group).toHaveCount(2);
  await group.nth(1).getByTestId('list-filter-group-remove').click();
  await expect(group).toHaveCount(1);
  const saved = page.waitForResponse((r) => r.url().endsWith(`/api/crm/lists/${list.id}`) && r.request().method() === 'PATCH');
  await page.getByTestId('list-form-save').click();
  expect((await saved).ok()).toBe(true);
  await expect(page.getByTestId('list-filter-summary-group')).toHaveCount(1, NAV);

  const detail = await ok<ListDetail>(ctx.request.get(`/api/crm/lists/${list.id}`));
  expect(JSON.parse(detail.list.filter)).toMatchObject({
    filters: [{ f: 'email', o: 'contains', v: tag }],
    groups: [{ filters: [{ f: 'lifecycle', o: 'is', v: 'customer' }, { f: 'name', o: 'contains', v: 'Vip' }], match: 'any' }],
  });
  expect(detail.members.map((m) => m.email).sort()).toEqual([`a-${tag}@grp.test`, `b-${tag}@grp.test`]);
  await ctx.close();

  for (const look of LOOKS) {
    for (const theme of ['light', 'dark'] as const) {
      for (const phone of [false, true]) {
        const c = await contextFor(browser, baseURL!, email, phone, theme);
        await ok(c.request.put('/api/profile/look', { data: { look } }));
        const p = await c.newPage();
        p.on('pageerror', (e) => errors.push(`pageerror ${e.message}`));
        const label = `list-groups ${look} ${theme} ${phone ? 390 : 1280}`;
        await p.goto(`/en/app/crm/lists/${list.id}`, { waitUntil: 'domcontentloaded' });
        await expect(p.locator('html')).toHaveAttribute('data-look', look);
        await expect(p.getByTestId('list-filter-summary-group')).toHaveCount(1, NAV);
        await p.getByTestId('list-filter-summary').getByRole('button').click();
        const box = p.getByTestId('list-filter-group').first();
        await expect(box.getByTestId('list-group-match')).toHaveValue('any');
        await box.evaluate((el) => el.scrollIntoView({ block: 'center' }));
        await settle(p);
        await check(p, label, { tap: phone });
        const [sw, cw] = await box.evaluate((el) => [el.scrollWidth, el.clientWidth]);
        expect(sw, label).toBeLessThanOrEqual(cw + 1);
        const [dsw, dcw] = await p.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.clientWidth]);
        expect(dsw, `${label} page`).toBeLessThanOrEqual(dcw + 1);
        for (const el of await box.locator('select, input, button').all()) {
          const b = await el.boundingBox();
          if (b) expect(b.x + b.width, label).toBeLessThanOrEqual((phone ? PHONE.width : 1280) + 1);
        }
        if (SHOTS) await (phone ? p : box).screenshot({ path: `${SHOTS}/${label.replace(/ /g, '-')}.png` });
        await c.close();
      }
    }
  }
  expect(errors, errors.join('\n')).toEqual([]);
});
