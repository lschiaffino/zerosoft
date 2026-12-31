import { expect, test, type APIResponse, type Browser } from '@playwright/test';
import { PHONE, check, setTheme, settle } from './responsive-audit';

/**
 * CRM: listas de tickets en los workflows de tickets (como "List membership" en los
 * workflows de tickets de HubSpot). En el editor de un workflow de tickets el filtro de
 * inscripción pasa a "Pertenencia a una lista" del ticket y ofrece las listas de tickets
 * (no las de contactos); "Agregar a una lista" y "Quitar de una lista" ofrecen las listas
 * estáticas de tickets en su grupo. Se guarda y vuelve igual. Por la API, el ticket que está
 * en Triage y cambia de prioridad pasa de Triage a Atendidos; el que no está, no entra.
 * Después el editor en los cinco aspectos, claro y oscuro, a 1280 y 390, sin scroll lateral.
 * Workspace propio; datos inventados.
 */

const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;
const NAV = { timeout: 90_000 };
const SHOTS = process.env.E2E_SHOTS_DIR || process.env.LOOKS_SHOTS || (process.env.CI ? 'test-results/wf-ticket-lists-shots' : '');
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

test('workflow de tickets: filtro por lista de tickets y acciones que mueven el ticket entre listas; cinco aspectos', async ({ browser, baseURL }) => {
  test.setTimeout(600_000);
  const tag = uid();
  const email = `wftl-${tag}@crm-wftl-e2e.test`;
  const ctx = await contextFor(browser, baseURL!, email, false, 'light');
  const r = ctx.request;
  await ok(r.post('/api/onboarding', { data: { kind: 'full', mode: 'team', name: 'Support', locale: 'en', apps: ['crm'] } }));
  await r.post('/api/tours', { data: { kind: 'off', off: true } });
  const triage = await ok<{ id: string }>(r.post('/api/crm/lists', { data: { name: `Triage ${tag}`, entity: 'tickets', kind: 'static' } }));
  const done = await ok<{ id: string }>(r.post('/api/crm/lists', { data: { name: `Done ${tag}`, entity: 'tickets', kind: 'static' } }));
  const urgent = await ok<{ id: string }>(
    r.post('/api/crm/lists', { data: { name: `Urgent ${tag}`, entity: 'tickets', kind: 'dynamic', filter: { filters: [{ f: 'priority', o: 'is', v: 'urgent' }] } } }),
  );
  const people = await ok<{ id: string }>(r.post('/api/crm/lists', { data: { name: `People ${tag}` } }));
  const wf = await ok<{ id: string }>(
    r.post('/api/crm/workflows', {
      data: {
        name: `Triage ${tag}`,
        enabled: true,
        settings: { reenroll: true, filters: [{ entity: 'ticket', field: 'priority', op: 'is_set' }] },
        triggers: [{ type: 'ticket_updated', config: { field: 'priority' } }],
        actions: [
          { type: 'add_to_list', config: { listId: people.id } },
          { type: 'remove_from_list', config: { listId: people.id } },
        ],
      },
    }),
  );
  const errors: string[] = [];
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(`pageerror ${e.message}`));

  // Filtro: el ticket es miembro de una lista de tickets (las de contactos no se ofrecen para el ticket).
  await page.goto(`/en/app/crm/workflows/${wf.id}`);
  const filter = page.getByTestId('workflow-filter').first();
  await expect(filter.getByTestId('workflow-filter-entity')).toHaveValue('ticket', NAV);
  await filter.getByTestId('workflow-filter-kind').selectOption('list');
  const filterList = filter.getByTestId('workflow-filter-list');
  await expect(filterList.locator(`option[value="${triage.id}"]`)).toHaveCount(1);
  await expect(filterList.locator(`option[value="${urgent.id}"]`)).toHaveCount(1);
  await expect(filterList.locator(`option[value="${people.id}"]`)).toHaveCount(0);
  await filterList.selectOption(triage.id);

  // Acciones: las listas estáticas de tickets en su grupo; la dinámica no (no se le agregan registros).
  const add = page.getByTestId('workflow-add-list');
  await expect(add.locator(`optgroup option[value="${done.id}"]`)).toHaveCount(1);
  await expect(add.locator(`option[value="${urgent.id}"]`)).toHaveCount(0);
  await expect(add.locator(`option[value="${people.id}"]`)).toHaveCount(1);
  await add.selectOption(done.id);
  const remove = page.getByTestId('workflow-remove-list');
  await expect(remove.locator(`option[value="${triage.id}"]`)).toHaveCount(1);
  await remove.selectOption(triage.id);
  await page.getByTestId('workflow-save').click();
  await expect(page.locator('.crm-savebar [role="status"][data-tone="ok"]').first()).toBeVisible(NAV);

  const saved = await ok<{ settings: { filters: Array<Record<string, unknown>> }; actions: Array<{ type: string; config: Record<string, unknown> }> }>(
    r.get(`/api/crm/workflows/${wf.id}`),
  );
  expect(saved.settings.filters).toEqual([{ entity: 'ticket', field: '@list', op: 'equals', value: triage.id }]);
  expect(saved.actions.map((a) => [a.type, a.config.listId])).toEqual([
    ['add_to_list', done.id],
    ['remove_from_list', triage.id],
  ]);
  await page.reload();
  await expect(page.getByTestId('workflow-filter').first().getByTestId('workflow-filter-list')).toHaveValue(triage.id, NAV);
  await expect(page.getByTestId('workflow-add-list')).toHaveValue(done.id);
  await expect(page.getByTestId('workflow-remove-list')).toHaveValue(triage.id);

  // Corre: el ticket de Triage que cambia de prioridad pasa a Done; el otro no entra.
  const inTriage = await ok<{ id: string }>(r.post('/api/crm/tickets', { data: { name: `Down ${tag}`, priority: 'low' } }));
  const outside = await ok<{ id: string }>(r.post('/api/crm/tickets', { data: { name: `Slow ${tag}`, priority: 'low' } }));
  await ok(r.post(`/api/crm/lists/${triage.id}/members`, { data: { recordIds: [inTriage.id] } }));
  await ok(r.patch(`/api/crm/tickets/${inTriage.id}`, { data: { priority: 'high' } }));
  await ok(r.patch(`/api/crm/tickets/${outside.id}`, { data: { priority: 'high' } }));
  const ticketsOf = async (id: string) => (await ok<{ tickets: Array<{ id: string }> }>(r.get(`/api/crm/lists/${id}`))).tickets.map((t) => t.id);
  await expect.poll(() => ticketsOf(done.id), NAV).toEqual([inTriage.id]);
  expect(await ticketsOf(triage.id)).toEqual([]);

  // El historial del workflow nombra solo el ticket que entró.
  await page.reload();
  const runs = page.getByTestId('workflow-runs');
  await expect(runs.locator(`a[href$="/app/crm/tickets/${inTriage.id}"]`)).toBeVisible(NAV);
  await expect(runs.locator(`a[href$="/app/crm/tickets/${outside.id}"]`)).toHaveCount(0);
  await ctx.close();

  for (const look of LOOKS) {
    for (const theme of ['light', 'dark'] as const) {
      for (const phone of [false, true]) {
        const c = await contextFor(browser, baseURL!, email, phone, theme);
        await ok(c.request.put('/api/profile/look', { data: { look } }));
        const p = await c.newPage();
        p.on('pageerror', (e) => errors.push(`pageerror ${e.message}`));
        const label = `wf-ticket-lists ${look} ${theme} ${phone ? 390 : 1280}`;
        await p.goto(`/en/app/crm/workflows/${wf.id}`, { waitUntil: 'domcontentloaded' });
        await expect(p.locator('html')).toHaveAttribute('data-look', look);
        const box = p.getByTestId('workflow-enrollment').first();
        const list = box.getByTestId('workflow-filter-list').first();
        await expect(list).toHaveValue(triage.id, NAV);
        await list.evaluate((el) => el.scrollIntoView({ block: 'center' }));
        await settle(p);
        await check(p, label, { tap: phone });
        const [sw, cw] = await box.evaluate((el) => [el.scrollWidth, el.clientWidth]);
        expect(sw, label).toBeLessThanOrEqual(cw + 1);
        expect(await p.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), label).toBeLessThanOrEqual(0);
        if (SHOTS) await (phone ? p : box).screenshot({ path: `${SHOTS}/${label.replace(/ /g, '-')}.png` });
        await c.close();
      }
    }
  }
  expect(errors, errors.join('\n')).toEqual([]);
});
