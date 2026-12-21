import { expect, test, type APIResponse, type Browser } from '@playwright/test';
import { PHONE, check, setTheme, settle } from './responsive-audit';

/**
 * CRM workflows: acción "Crear un ticket" (como "Crear registro › Ticket" de HubSpot).
 * En el editor se elige el pipeline de tickets, una etapa y la prioridad; se guarda y
 * vuelve igual. Por la API, un contacto nuevo dispara el workflow y su ticket aparece
 * asociado al contacto, en esa etapa y con esa prioridad. Después el editor en los cinco
 * aspectos, claro y oscuro, a 1280 y 390, sin scroll lateral. Workspace propio; datos
 * inventados.
 */

const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;
const NAV = { timeout: 90_000 };
const SHOTS = process.env.LOOKS_SHOTS || (process.env.CI ? 'test-results/wf-ticket-shots' : '');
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

type Pipeline = { id: string; stages: Array<{ id: string; kind: string }> };

test('acción crear un ticket: editor, guardado y el ticket del contacto; cinco aspectos', async ({ browser, baseURL }) => {
  test.setTimeout(600_000);
  const tag = uid();
  const email = `wfticket-${tag}@crm-wfticket-e2e.test`;
  const ctx = await contextFor(browser, baseURL!, email, false, 'light');
  await ok(ctx.request.post('/api/onboarding', { data: { kind: 'full', mode: 'team', name: 'Tickets', locale: 'en', apps: ['crm'] } }));
  await ctx.request.post('/api/tours', { data: { kind: 'off', off: true } });
  const { rows: pipelines } = await ok<{ rows: Pipeline[] }>(ctx.request.get('/api/crm/ticket-pipelines'));
  const pipeline = pipelines[0];
  const stage = pipeline.stages.filter((s) => s.kind !== 'closed')[1] ?? pipeline.stages[0];
  const wf = await ok<{ id: string }>(
    ctx.request.post('/api/crm/workflows', {
      data: {
        name: `Ticket ${tag}`,
        enabled: true,
        triggers: [{ type: 'contact_created' }],
        actions: [{ type: 'create_ticket', config: { name: `Onboarding ${tag}`, pipelineId: '', stageId: '', priority: '' } }],
      },
    }),
  );
  const errors: string[] = [];
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(`pageerror ${e.message}`));

  await page.goto(`/en/app/crm/workflows/${wf.id}`);
  const action = page.getByTestId('workflow-action').first();
  await expect(action.getByTestId('workflow-ticket-name')).toHaveValue(`Onboarding ${tag}`, NAV);
  // Sin pipeline la etapa no se puede elegir.
  await expect(action.getByTestId('workflow-ticket-stage')).toBeDisabled();
  await action.getByTestId('workflow-ticket-pipeline').selectOption(pipeline.id);
  await expect(action.getByTestId('workflow-ticket-stage')).toBeEnabled();
  await action.getByTestId('workflow-ticket-stage').selectOption(stage.id);
  await action.getByTestId('workflow-ticket-priority').selectOption('urgent');
  await page.getByTestId('workflow-save').click();
  await expect(page.locator('.crm-savebar [role="status"][data-tone="ok"]').first()).toBeVisible(NAV);

  const saved = await ok<{ actions: Array<{ type: string; config: Record<string, unknown> }> }>(ctx.request.get(`/api/crm/workflows/${wf.id}`));
  expect(saved.actions[0]).toMatchObject({ type: 'create_ticket', config: { pipelineId: pipeline.id, stageId: stage.id, priority: 'urgent' } });
  await page.reload();
  const again = page.getByTestId('workflow-action').first();
  await expect(again.getByTestId('workflow-ticket-pipeline')).toHaveValue(pipeline.id, NAV);
  await expect(again.getByTestId('workflow-ticket-stage')).toHaveValue(stage.id);
  await expect(again.getByTestId('workflow-ticket-priority')).toHaveValue('urgent');

  // Corre: un contacto nuevo tiene su ticket en esa etapa y con esa prioridad.
  const contact = await ok<{ id: string }>(ctx.request.post('/api/crm/contacts', { data: { firstName: `Tk${tag}`, email: `tk-${tag}@ticket.test` } }));
  await expect
    .poll(async () => {
      const r = await ok<{ rows: Array<{ name: string; stage_id: string; priority: string; contact_id: string | null }> }>(
        ctx.request.get(`/api/crm/tickets?contactId=${contact.id}`),
      );
      return r.rows.map((t) => [t.name, t.stage_id, t.priority, t.contact_id]);
    }, NAV)
    .toEqual([[`Onboarding ${tag}`, stage.id, 'urgent', contact.id]]);
  await ctx.close();

  for (const look of LOOKS) {
    for (const theme of ['light', 'dark'] as const) {
      for (const phone of [false, true]) {
        const c = await contextFor(browser, baseURL!, email, phone, theme);
        await ok(c.request.put('/api/profile/look', { data: { look } }));
        const p = await c.newPage();
        p.on('pageerror', (e) => errors.push(`pageerror ${e.message}`));
        const label = `wf-ticket ${look} ${theme} ${phone ? 390 : 1280}`;
        await p.goto(`/en/app/crm/workflows/${wf.id}`, { waitUntil: 'domcontentloaded' });
        await expect(p.locator('html')).toHaveAttribute('data-look', look);
        const box = p.getByTestId('workflow-action').first();
        await expect(box.getByTestId('workflow-ticket-priority')).toHaveValue('urgent', NAV);
        await box.evaluate((el) => el.scrollIntoView({ block: 'center' }));
        await settle(p);
        await check(p, label, { tap: phone });
        const [sw, cw] = await box.evaluate((el) => [el.scrollWidth, el.clientWidth]);
        expect(sw, label).toBeLessThanOrEqual(cw + 1);
        const [dsw, dcw] = await p.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.clientWidth]);
        expect(dsw, `${label} page`).toBeLessThanOrEqual(dcw + 1);
        for (const el of await box.locator('.wf-config select, .wf-config input').all()) {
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
