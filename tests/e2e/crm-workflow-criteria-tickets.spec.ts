import { expect, test, type APIResponse, type Browser } from '@playwright/test';
import { PHONE, check, setTheme, settle } from './responsive-audit';

/**
 * CRM: inscripción por criterios en tickets (como "When filter criteria is met" de HubSpot
 * en los workflows de tickets). En el editor se elige "El registro cumple los criterios"
 * sobre Tickets: el criterio arranca en Ticket y la acción puede cambiar el ticket. Se
 * guarda y vuelve igual. Por la API, un ticket urgente entra y cambia de nombre; uno de
 * prioridad baja no, hasta que pasa a urgente. Después el editor en los cinco aspectos,
 * claro y oscuro, a 1280 y 390, sin scroll lateral. Workspace propio; datos inventados.
 */

const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;
const NAV = { timeout: 90_000 };
const SHOTS = process.env.LOOKS_SHOTS || (process.env.CI ? 'test-results/wf-criteria-tickets-shots' : '');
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

test('workflow por criterios sobre tickets: se arma en el editor, corre al crear o cambiar el ticket; cinco aspectos', async ({ browser, baseURL }) => {
  test.setTimeout(600_000);
  const tag = uid();
  const email = `wfcrit-${tag}@crm-wfcrit-e2e.test`;
  const ctx = await contextFor(browser, baseURL!, email, false, 'light');
  await ok(ctx.request.post('/api/onboarding', { data: { kind: 'full', mode: 'team', name: 'Support', locale: 'en', apps: ['crm'] } }));
  await ctx.request.post('/api/tours', { data: { kind: 'off', off: true } });
  const wf = await ok<{ id: string }>(
    ctx.request.post('/api/crm/workflows', {
      data: {
        name: `Urgent ${tag}`,
        enabled: true,
        triggers: [{ type: 'contact_created' }],
        actions: [{ type: 'update_field', config: { entity: 'contact', field: 'x', value: 'y' } }],
      },
    }),
  );
  const errors: string[] = [];
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(`pageerror ${e.message}`));

  await page.goto(`/en/app/crm/workflows/${wf.id}`);
  const trigger = page.getByTestId('workflow-trigger-step').first();
  await trigger.getByTestId('workflow-trigger').selectOption('criteria_met', NAV);
  const entity = trigger.getByTestId('workflow-criteria-entity');
  await expect(entity.locator('option[value="ticket"]')).toHaveCount(1);
  await expect(entity.locator('option[value="lead"]')).toHaveCount(1);
  await entity.selectOption('ticket');

  // El criterio arranca en Ticket (es un workflow de tickets).
  await page.getByTestId('workflow-add-filter').first().click();
  const filter = page.getByTestId('workflow-filter').first();
  await expect(filter.getByTestId('workflow-filter-entity')).toHaveValue('ticket');
  await filter.getByTestId('workflow-filter-field').fill('priority');
  await filter.getByTestId('workflow-filter-value').fill('urgent');

  const action = page.getByTestId('workflow-action').first();
  await action.getByTestId('workflow-action-entity').selectOption('ticket');
  await action.getByTestId('workflow-update-field').fill('name');
  await action.getByTestId('workflow-update-value').fill(`Escalated ${tag}`);
  await page.getByTestId('workflow-save').click();
  await expect(page.locator('.crm-savebar [role="status"][data-tone="ok"]').first()).toBeVisible(NAV);

  const saved = await ok<{
    triggers: Array<{ type: string; config: Record<string, unknown> }>;
    settings: { filters: Array<Record<string, unknown>> };
  }>(ctx.request.get(`/api/crm/workflows/${wf.id}`));
  expect(saved.triggers[0]).toMatchObject({ type: 'criteria_met', config: { entity: 'ticket' } });
  expect(saved.settings.filters[0]).toMatchObject({ entity: 'ticket', field: 'priority', op: 'equals', value: 'urgent' });
  await page.reload();
  const again = page.getByTestId('workflow-trigger-step').first();
  await expect(again.getByTestId('workflow-criteria-entity')).toHaveValue('ticket', NAV);
  await expect(page.getByTestId('workflow-action').first().getByTestId('workflow-action-entity')).toHaveValue('ticket');

  // Corre: el urgente entra al crearse; el de prioridad baja, cuando pasa a urgente.
  const urgent = await ok<{ id: string }>(ctx.request.post('/api/crm/tickets', { data: { name: `Down ${tag}`, priority: 'urgent' } }));
  const low = await ok<{ id: string }>(ctx.request.post('/api/crm/tickets', { data: { name: `Slow ${tag}`, priority: 'low' } }));
  await expect.poll(async () => (await ok<{ name: string }>(ctx.request.get(`/api/crm/tickets/${urgent.id}`))).name, NAV).toBe(`Escalated ${tag}`);
  expect((await ok<{ name: string }>(ctx.request.get(`/api/crm/tickets/${low.id}`))).name).toBe(`Slow ${tag}`);
  await ok(ctx.request.patch(`/api/crm/tickets/${low.id}`, { data: { priority: 'urgent' } }));
  await expect.poll(async () => (await ok<{ name: string }>(ctx.request.get(`/api/crm/tickets/${low.id}`))).name, NAV).toBe(`Escalated ${tag}`);

  // El historial del workflow nombra los tickets con su link.
  await page.reload();
  const runs = page.getByTestId('workflow-runs');
  await expect(runs.locator(`a[href$="/app/crm/tickets/${urgent.id}"]`)).toBeVisible(NAV);
  await expect(runs.locator(`a[href$="/app/crm/tickets/${low.id}"]`)).toBeVisible();
  await ctx.close();

  for (const look of LOOKS) {
    for (const theme of ['light', 'dark'] as const) {
      for (const phone of [false, true]) {
        const c = await contextFor(browser, baseURL!, email, phone, theme);
        await ok(c.request.put('/api/profile/look', { data: { look } }));
        const p = await c.newPage();
        p.on('pageerror', (e) => errors.push(`pageerror ${e.message}`));
        const label = `wf-criteria-tickets ${look} ${theme} ${phone ? 390 : 1280}`;
        await p.goto(`/en/app/crm/workflows/${wf.id}`, { waitUntil: 'domcontentloaded' });
        await expect(p.locator('html')).toHaveAttribute('data-look', look);
        const box = p.getByTestId('workflow-trigger-step').first();
        await expect(box.getByTestId('workflow-criteria-entity')).toHaveValue('ticket', NAV);
        await box.evaluate((el) => el.scrollIntoView({ block: 'center' }));
        await settle(p);
        await check(p, label, { tap: phone });
        const [dsw, dcw] = await p.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.clientWidth]);
        expect(dsw, `${label} page`).toBeLessThanOrEqual(dcw + 1);
        if (SHOTS) await (phone ? p : box).screenshot({ path: `${SHOTS}/${label.replace(/ /g, '-')}.png` });
        await c.close();
      }
    }
  }
  expect(errors, errors.join('\n')).toEqual([]);
});
