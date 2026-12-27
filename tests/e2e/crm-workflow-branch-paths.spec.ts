import { expect, test, type APIResponse, type Browser, type Page } from '@playwright/test';
import { PHONE, check, setTheme, settle } from './responsive-audit';

/**
 * CRM workflows: una rama con varios caminos (como la rama "según el valor de una
 * propiedad" de HubSpot). En el editor una rama Sí/No pasa a varios caminos, se completa,
 * se agrega y se quita un camino, y las acciones de abajo eligen su camino o "Ninguno se
 * cumplió"; se guarda y vuelve igual. Por la API, un contacto que cumple el primer camino
 * corre solo esa acción y uno que no cumple ninguno corre la de "ninguno" (se ve en el
 * registro por acción). Después el editor en los cinco aspectos, claro y oscuro, a 1280 y
 * 390, sin scroll lateral. Workspace propio; datos inventados.
 */

const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;
const NAV = { timeout: 90_000 };
const SHOTS = process.env.LOOKS_SHOTS || (process.env.CI ? 'test-results/wf-paths-shots' : '');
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

/** Resultado de cada paso del registro por acción de la inscripción de este contacto. */
async function stepOutcomes(page: Page, workflowId: string, contactName: string): Promise<string[]> {
  await page.goto(`/en/app/crm/workflows/${workflowId}`);
  const runs = page.getByTestId('workflow-runs');
  const row = runs.getByRole('row').filter({ has: page.getByRole('link', { name: contactName }) });
  await expect(row).toHaveCount(1, NAV);
  await row.getByTestId('workflow-run-toggle').click();
  const log = runs.getByTestId('workflow-run-log');
  await expect(log).toBeVisible();
  return log.locator('.wf-run-step').evaluateAll((els) => els.map((el) => el.getAttribute('data-outcome') ?? ''));
}

test('rama con varios caminos: editor, guardado y qué corre cada contacto; cinco aspectos', async ({ browser, baseURL }) => {
  test.setTimeout(600_000);
  const tag = uid();
  const email = `wfpaths-${tag}@crm-wfpaths-e2e.test`;
  const ctx = await contextFor(browser, baseURL!, email, false, 'light');
  await ok(ctx.request.post('/api/onboarding', { data: { kind: 'full', mode: 'team', name: 'Paths', locale: 'en', apps: ['crm'] } }));
  await ctx.request.post('/api/tours', { data: { kind: 'off', off: true } });
  const wf = await ok<{ id: string }>(
    ctx.request.post('/api/crm/workflows', {
      data: {
        name: `Paths ${tag}`,
        enabled: true,
        triggers: [{ type: 'contact_created' }],
        actions: [
          { type: 'branch', config: { entity: 'contact', field: 'city', op: 'equals', value: 'x' } },
          { type: 'create_task', config: { subject: `First ${tag}`, when: 'yes' } },
          { type: 'create_task', config: { subject: `None ${tag}`, when: 'no' } },
        ],
      },
    }),
  );
  const errors: string[] = [];
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(`pageerror ${e.message}`));

  // Editor: la rama Sí/No pasa a varios caminos (arranca con dos).
  await page.goto(`/en/app/crm/workflows/${wf.id}`);
  const actions = page.getByTestId('workflow-action');
  await expect(actions).toHaveCount(3, NAV);
  const branch = actions.nth(0);
  await branch.getByTestId('workflow-branch-mode').selectOption('paths');
  const paths = branch.getByTestId('workflow-branch-path');
  await expect(paths).toHaveCount(2);
  await expect(branch.getByTestId('workflow-branch-none')).toBeVisible();
  // Las acciones que estaban en Sí/No vuelven a "Siempre": esas ramas ya no existen.
  await expect(actions.nth(1).getByLabel('Run when')).toHaveValue('');
  await paths.nth(0).getByLabel('Value').fill(`Rosario${tag}`);
  await paths.nth(1).getByLabel('Condition').selectOption('contains');
  await paths.nth(1).getByLabel('Value').fill(`Lima${tag}`);
  // Un tercer camino se agrega y se quita.
  await branch.getByTestId('workflow-add-branch-path').click();
  await expect(paths).toHaveCount(3);
  await paths.nth(2).getByTestId('workflow-branch-path-remove').click();
  await expect(paths).toHaveCount(2);
  // Abajo: la primera tarea en el camino 1, la segunda en "Ninguno se cumplió".
  const firstWhen = actions.nth(1).getByLabel('Run when');
  await expect(firstWhen.locator('option')).toHaveCount(4); // Siempre, camino 1, camino 2, ninguno
  await firstWhen.selectOption({ index: 1 });
  await actions.nth(2).getByLabel('Run when').selectOption('none');
  await page.getByTestId('workflow-save').click();
  await expect(page.locator('.crm-savebar [role="status"][data-tone="ok"]').first()).toBeVisible(NAV);

  const saved = await ok<{ actions: Action[] }>(ctx.request.get(`/api/crm/workflows/${wf.id}`));
  const cfg = saved.actions[0].config as { mode: string; paths: Array<{ id: string; op: string; value?: string }> };
  expect(cfg.mode).toBe('paths');
  expect(cfg.paths.map((p) => [p.op, p.value])).toEqual([
    ['equals', `Rosario${tag}`],
    ['contains', `Lima${tag}`],
  ]);
  expect(saved.actions[1].config.when).toBe(`path:${cfg.paths[0].id}`);
  expect(saved.actions[2].config.when).toBe('none');
  await page.reload();
  await expect(page.getByTestId('workflow-action').nth(0).getByTestId('workflow-branch-path')).toHaveCount(2, NAV);
  await expect(page.getByTestId('workflow-action').nth(1).getByLabel('Run when')).toHaveValue(`path:${cfg.paths[0].id}`);

  // Corre: cumple el camino 1 → solo la primera tarea; ninguno → solo la de "ninguno".
  await ok(ctx.request.post('/api/crm/contacts', { data: { firstName: `Ro${tag}`, email: `ro-${tag}@paths.test`, city: `Rosario${tag}` } }));
  await ok(ctx.request.post('/api/crm/contacts', { data: { firstName: `Ne${tag}`, email: `ne-${tag}@paths.test`, city: 'Quito' } }));
  expect(await stepOutcomes(page, wf.id, `Ro${tag}`)).toEqual(['ok', 'ok', 'skipped']);
  expect(await stepOutcomes(page, wf.id, `Ne${tag}`)).toEqual(['ok', 'skipped', 'ok']);
  await ctx.close();

  for (const look of LOOKS) {
    for (const theme of ['light', 'dark'] as const) {
      for (const phone of [false, true]) {
        const c = await contextFor(browser, baseURL!, email, phone, theme);
        await ok(c.request.put('/api/profile/look', { data: { look } }));
        const p = await c.newPage();
        p.on('pageerror', (e) => errors.push(`pageerror ${e.message}`));
        const label = `wf-paths ${look} ${theme} ${phone ? 390 : 1280}`;
        await p.goto(`/en/app/crm/workflows/${wf.id}`, { waitUntil: 'domcontentloaded' });
        await expect(p.locator('html')).toHaveAttribute('data-look', look);
        const box = p.getByTestId('workflow-action').first();
        await expect(box.getByTestId('workflow-branch-path')).toHaveCount(2, NAV);
        await box.getByTestId('workflow-branch-path').first().evaluate((el) => el.scrollIntoView({ block: 'center' }));
        await settle(p);
        await check(p, label, { tap: phone });
        const [sw, cw] = await box.evaluate((el) => [el.scrollWidth, el.clientWidth]);
        expect(sw, label).toBeLessThanOrEqual(cw + 1);
        const [dsw, dcw] = await p.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.clientWidth]);
        expect(dsw, `${label} page`).toBeLessThanOrEqual(dcw + 1);
        // Los controles de cada camino quedan dentro de la pantalla.
        for (const el of await box.locator('.wf-path select, .wf-path input, .wf-path button').all()) {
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
