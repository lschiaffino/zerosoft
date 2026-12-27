import { expect, test, type APIResponse, type Browser } from '@playwright/test';
import { e2eDb } from './helpers/db';
import { PHONE, check, setTheme, settle } from './responsive-audit';

/**
 * CRM workflows: esperar hasta que el registro entre en una lista (la espera por evento
 * "List membership" de HubSpot). En el editor la espera por evento pasa a "Entra en una
 * lista", sin lista no deja guardar, se elige la lista y vuelve igual al recargar. Por la
 * API, el contacto que entra a esa lista estática sale de la espera y el que no, sigue
 * esperando. Después la espera en los cinco aspectos, claro y oscuro, a 1280 y 390.
 * Workspace propio; datos inventados.
 */

const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;
const NAV = { timeout: 90_000 };
const SHOTS = process.env.LOOKS_SHOTS || (process.env.CI ? 'test-results/wf-wait-list-shots' : '');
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

type Action = { type: string; config: Record<string, unknown> };

/** Lo que espera la inscripción de ese contacto en el workflow (null: ya no espera un evento). */
async function waitKeyOf(workflowId: string, contactId: string): Promise<string | null> {
  const db = e2eDb();
  try {
    const rows = (await db.execute({ sql: 'SELECT wait_key FROM crm_workflow_runs WHERE workflow_id = ? AND trigger_entity_id = ?', args: [workflowId, contactId] })).rows;
    expect(rows).toHaveLength(1);
    return (rows[0].wait_key as string | null) ?? null;
  } finally {
    db.close();
  }
}

test('esperar hasta entrar en una lista: editor, guardado y la inscripción que despierta; cinco aspectos', async ({ browser, baseURL }) => {
  test.setTimeout(600_000);
  const tag = uid();
  const email = `wfwait-${tag}@crm-wfwait-e2e.test`;
  const ctx = await contextFor(browser, baseURL!, email, false, 'light');
  await ok(ctx.request.post('/api/onboarding', { data: { kind: 'full', mode: 'team', name: 'Wait', locale: 'en', apps: ['crm'] } }));
  await ctx.request.post('/api/tours', { data: { kind: 'off', off: true } });
  const demo = await ok<{ id: string }>(ctx.request.post('/api/crm/lists', { data: { name: `Demo ${tag}` } }));
  const other = await ok<{ id: string }>(ctx.request.post('/api/crm/lists', { data: { name: `Other ${tag}` } }));
  const wf = await ok<{ id: string }>(
    ctx.request.post('/api/crm/workflows', {
      data: {
        name: `Wait ${tag}`,
        enabled: true,
        triggers: [{ type: 'contact_created' }],
        actions: [
          { type: 'delay', config: { mode: 'event', event: 'form_submitted', timeoutAmount: 3, timeoutUnit: 'days' } },
          { type: 'create_task', config: { subject: `Joined ${tag}`, when: 'yes' } },
        ],
      },
    }),
  );
  const errors: string[] = [];
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(`pageerror ${e.message}`));

  // Editor: la espera pasa a "Entra en una lista"; sin lista no se guarda.
  await page.goto(`/en/app/crm/workflows/${wf.id}`);
  const wait = page.getByTestId('workflow-delay').first();
  await expect(wait).toBeVisible(NAV);
  await wait.getByTestId('workflow-delay-event').selectOption('list_joined');
  const list = wait.getByTestId('workflow-delay-list');
  await expect(list).toBeVisible();
  await expect(list.locator(`option[value="${demo.id}"]`)).toHaveCount(1);
  await expect(list.locator(`option[value="${other.id}"]`)).toHaveCount(1);
  await page.getByTestId('workflow-save').click();
  await expect(list).toHaveAttribute('aria-invalid', 'true');
  await list.selectOption(demo.id);
  await expect(list).not.toHaveAttribute('aria-invalid', 'true');
  const saved = page.waitForResponse((r) => r.request().method() === 'PATCH' && r.url().includes(`/api/crm/workflows/${wf.id}`));
  await page.getByTestId('workflow-save').click();
  expect((await saved).status()).toBe(200);
  const actionsNow = async () => (await ok<{ actions: Action[] }>(ctx.request.get(`/api/crm/workflows/${wf.id}`))).actions;
  expect((await actionsNow())[0].config).toMatchObject({ mode: 'event', event: 'list_joined', listId: demo.id, eventEntity: 'contact' });
  await page.reload();
  await expect(page.getByTestId('workflow-delay').first().getByTestId('workflow-delay-list')).toHaveValue(demo.id, NAV);

  // El que entra a la lista elegida sale de la espera (queda para retomar ya); el que entra a otra sigue esperando.
  const gia = await ok<{ id: string }>(ctx.request.post('/api/crm/contacts', { data: { firstName: `Gia${tag}`, email: `gia-${tag}@wait.test` } }));
  const noa = await ok<{ id: string }>(ctx.request.post('/api/crm/contacts', { data: { firstName: `Noa${tag}`, email: `noa-${tag}@wait.test` } }));
  await ok(ctx.request.post(`/api/crm/lists/${demo.id}/members`, { data: { contactIds: [gia.id] } }));
  await ok(ctx.request.post(`/api/crm/lists/${other.id}/members`, { data: { contactIds: [noa.id] } }));
  await page.reload();
  const runs = page.getByTestId('workflow-runs');
  await expect(runs.getByRole('link', { name: `Gia${tag}` })).toBeVisible(NAV);
  await expect(runs.getByRole('link', { name: `Noa${tag}` })).toBeVisible();
  // Gia despertó (el cron de cada minuto la retoma por "si pasó"); Noa sigue esperando entrar en la lista.
  expect(await waitKeyOf(wf.id, gia.id)).toBeNull();
  expect(await waitKeyOf(wf.id, noa.id)).toBe(`list_joined:contact:${noa.id}`);
  await ctx.close();

  for (const look of LOOKS) {
    for (const theme of ['light', 'dark'] as const) {
      for (const phone of [false, true]) {
        const c = await contextFor(browser, baseURL!, email, phone, theme);
        await ok(c.request.put('/api/profile/look', { data: { look } }));
        const p = await c.newPage();
        p.on('pageerror', (e) => errors.push(`pageerror ${e.message}`));
        const label = `wf-wait-list ${look} ${theme} ${phone ? 390 : 1280}`;
        await p.goto(`/en/app/crm/workflows/${wf.id}`, { waitUntil: 'domcontentloaded' });
        await expect(p.locator('html')).toHaveAttribute('data-look', look);
        const box = p.getByTestId('workflow-delay').first();
        const picked = box.getByTestId('workflow-delay-list');
        await expect(picked).toHaveValue(demo.id, NAV);
        await picked.evaluate((el) => el.scrollIntoView({ block: 'center' }));
        await settle(p);
        await check(p, label, { tap: phone });
        const [sw, cw] = await box.evaluate((el) => [el.scrollWidth, el.clientWidth]);
        expect(sw, label).toBeLessThanOrEqual(cw + 1);
        const overflow = await p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
        expect(overflow, label).toBeLessThanOrEqual(0);
        if (SHOTS) await (phone ? p : box).screenshot({ path: `${SHOTS}/${label.replace(/ /g, '-')}.png` });
        await c.close();
      }
    }
  }
  expect(errors, errors.join('\n')).toEqual([]);
});
