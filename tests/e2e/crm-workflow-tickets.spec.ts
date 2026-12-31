import { expect, test, type APIResponse, type Browser } from '@playwright/test';
import { PHONE, check, setTheme, settle } from './responsive-audit';

/**
 * CRM: workflows de tickets (como los "Ticket-based workflows" de HubSpot). En el editor
 * se elige "Propiedad del ticket cambiada" con prioridad → urgent, un filtro sobre la
 * fuente del ticket (la entidad Ticket aparece primero) y una acción que
 * cambia la descripción del ticket; se guarda y vuelve igual. Por la API, un ticket por
 * email que pasa a urgente corre el workflow y el historial del workflow lo nombra con
 * un link al ticket; uno por teléfono no entra. Después el editor en los cinco aspectos,
 * claro y oscuro, a 1280 y 390, sin scroll lateral. Workspace propio; datos inventados.
 */

const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;
const NAV = { timeout: 90_000 };
const SHOTS = process.env.LOOKS_SHOTS || (process.env.CI ? 'test-results/wf-tickets-shots' : '');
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

test('workflow de tickets: disparador, filtro y acción sobre el ticket; corre y se ve en el historial; cinco aspectos', async ({ browser, baseURL }) => {
  test.setTimeout(600_000);
  const tag = uid();
  const email = `wftickets-${tag}@crm-wftickets-e2e.test`;
  const ctx = await contextFor(browser, baseURL!, email, false, 'light');
  await ok(ctx.request.post('/api/onboarding', { data: { kind: 'full', mode: 'team', name: 'Support', locale: 'en', apps: ['crm'] } }));
  await ctx.request.post('/api/tours', { data: { kind: 'off', off: true } });
  const wf = await ok<{ id: string }>(
    ctx.request.post('/api/crm/workflows', {
      data: {
        name: `Escalar ${tag}`,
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
  await trigger.getByTestId('workflow-trigger').selectOption('ticket_updated', NAV);
  await trigger.getByTestId('workflow-trigger-field').fill('priority');
  await trigger.getByTestId('workflow-trigger-value').fill('urgent');

  // Filtro: en un workflow de tickets la entidad arranca en Ticket (y ofrece sus listas, crm-workflow-ticket-lists).
  await page.getByTestId('workflow-add-filter').first().click();
  const filter = page.getByTestId('workflow-filter').first();
  await expect(filter.getByTestId('workflow-filter-entity')).toHaveValue('ticket');
  await expect(filter.getByTestId('workflow-filter-kind').locator('option[value="list"]')).toHaveCount(1);
  await filter.getByTestId('workflow-filter-field').fill('source');
  await filter.getByTestId('workflow-filter-value').fill('email');

  const action = page.getByTestId('workflow-action').first();
  await action.getByTestId('workflow-action-entity').selectOption('ticket');
  await action.getByTestId('workflow-update-field').fill('description');
  await action.getByTestId('workflow-update-value').fill(`Escalated ${tag}`);
  await page.getByTestId('workflow-save').click();
  await expect(page.locator('.crm-savebar [role="status"][data-tone="ok"]').first()).toBeVisible(NAV);

  const saved = await ok<{
    triggers: Array<{ type: string; config: Record<string, unknown> }>;
    actions: Array<{ type: string; config: Record<string, unknown> }>;
    settings: { filters: Array<Record<string, unknown>> };
  }>(ctx.request.get(`/api/crm/workflows/${wf.id}`));
  expect(saved.triggers[0]).toMatchObject({ type: 'ticket_updated', config: { field: 'priority', value: 'urgent' } });
  expect(saved.settings.filters[0]).toMatchObject({ entity: 'ticket', field: 'source', op: 'equals', value: 'email' });
  expect(saved.actions[0]).toMatchObject({ type: 'update_field', config: { entity: 'ticket', field: 'description', value: `Escalated ${tag}` } });
  await page.reload();
  const again = page.getByTestId('workflow-trigger-step').first();
  await expect(again.getByTestId('workflow-trigger')).toHaveValue('ticket_updated', NAV);
  await expect(again.getByTestId('workflow-trigger-value')).toHaveValue('urgent');
  await expect(page.getByTestId('workflow-action').first().getByTestId('workflow-action-entity')).toHaveValue('ticket');

  // Corre: el ticket por email que pasa a urgente queda escalado; el de teléfono no entra.
  const byEmail = await ok<{ id: string }>(ctx.request.post('/api/crm/tickets', { data: { name: `Caído ${tag}`, source: 'email', priority: 'low' } }));
  const byPhone = await ok<{ id: string }>(ctx.request.post('/api/crm/tickets', { data: { name: `Lento ${tag}`, source: 'phone', priority: 'low' } }));
  await ok(ctx.request.patch(`/api/crm/tickets/${byEmail.id}`, { data: { priority: 'urgent' } }));
  await ok(ctx.request.patch(`/api/crm/tickets/${byPhone.id}`, { data: { priority: 'urgent' } }));
  await expect.poll(async () => (await ok<{ description: string }>(ctx.request.get(`/api/crm/tickets/${byEmail.id}`))).description, NAV).toBe(`Escalated ${tag}`);
  expect((await ok<{ description: string }>(ctx.request.get(`/api/crm/tickets/${byPhone.id}`))).description).toBe('');

  // El historial del workflow nombra el ticket con su link.
  await page.reload();
  const runs = page.getByTestId('workflow-runs');
  await expect(runs.locator(`a[href$="/app/crm/tickets/${byEmail.id}"]`)).toBeVisible(NAV);
  await expect(runs.locator(`a[href$="/app/crm/tickets/${byPhone.id}"]`)).toHaveCount(0);

  // La ficha del ticket lista el workflow en el que entró; la del otro, ninguno.
  await page.goto(`/en/app/crm/tickets/${byEmail.id}`);
  await expect(page.getByTestId('record-workflows').locator(`a[href$="/app/crm/workflows/${wf.id}"]`)).toBeVisible(NAV);
  await page.goto(`/en/app/crm/tickets/${byPhone.id}`);
  await expect(page.getByTestId('ticket-stage-badge')).toBeVisible(NAV);
  await expect(page.locator(`a[href$="/app/crm/workflows/${wf.id}"]`)).toHaveCount(0);
  await ctx.close();

  for (const look of LOOKS) {
    for (const theme of ['light', 'dark'] as const) {
      for (const phone of [false, true]) {
        const c = await contextFor(browser, baseURL!, email, phone, theme);
        await ok(c.request.put('/api/profile/look', { data: { look } }));
        const p = await c.newPage();
        p.on('pageerror', (e) => errors.push(`pageerror ${e.message}`));
        const label = `wf-tickets ${look} ${theme} ${phone ? 390 : 1280}`;
        await p.goto(`/en/app/crm/workflows/${wf.id}`, { waitUntil: 'domcontentloaded' });
        await expect(p.locator('html')).toHaveAttribute('data-look', look);
        const box = p.getByTestId('workflow-trigger-step').first();
        await expect(box.getByTestId('workflow-trigger-value')).toHaveValue('urgent', NAV);
        await box.evaluate((el) => el.scrollIntoView({ block: 'center' }));
        await settle(p);
        await check(p, label, { tap: phone });
        const [dsw, dcw] = await p.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.clientWidth]);
        expect(dsw, `${label} page`).toBeLessThanOrEqual(dcw + 1);
        for (const el of await p.locator('.wf-config select, .wf-config input').all()) {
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
