import { expect, test, type APIResponse, type Browser, type Page } from '@playwright/test';
import { PHONE, check, setTheme, settle } from './responsive-audit';

/**
 * CRM workflows: una rama con varios caminos donde cada camino mira su propia propiedad
 * (la rama "filtro Y/O" de HubSpot). En el editor una rama por valor de una propiedad pasa
 * a "cada una con su propiedad": los caminos heredan la propiedad de la rama y conservan
 * las acciones de abajo; el segundo camino pasa a mirar la empresa, se agrega un tercero
 * (pide su propiedad) y se quita. Se guarda y vuelve igual. Por la API, un contacto que
 * cumple el primer camino corre solo esa acción y uno que no cumple ninguno (sin empresa)
 * corre la de "ninguno". Después el editor en los cinco aspectos, claro y oscuro, a 1280 y
 * 390, sin scroll lateral. Workspace propio; datos inventados.
 */

const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;
const NAV = { timeout: 90_000 };
const SHOTS = process.env.LOOKS_SHOTS || (process.env.CI ? 'test-results/wf-criteria-shots' : '');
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

test('rama con una propiedad por camino: editor, guardado y qué corre cada contacto; cinco aspectos', async ({ browser, baseURL }) => {
  test.setTimeout(600_000);
  const tag = uid();
  const email = `wfcrit-${tag}@crm-wfcriteria-e2e.test`;
  const ctx = await contextFor(browser, baseURL!, email, false, 'light');
  await ok(ctx.request.post('/api/onboarding', { data: { kind: 'full', mode: 'team', name: 'Criteria', locale: 'en', apps: ['crm'] } }));
  await ctx.request.post('/api/tours', { data: { kind: 'off', off: true } });
  const wf = await ok<{ id: string }>(
    ctx.request.post('/api/crm/workflows', {
      data: {
        name: `Criteria ${tag}`,
        enabled: true,
        triggers: [{ type: 'contact_created' }],
        actions: [
          {
            type: 'branch',
            config: {
              mode: 'paths',
              entity: 'contact',
              field: 'city',
              paths: [
                { id: 'p1', op: 'equals', value: `Rosario${tag}` },
                { id: 'p2', op: 'equals', value: 'x' },
              ],
            },
          },
          { type: 'create_task', config: { subject: `First ${tag}`, when: 'path:p1' } },
          { type: 'create_task', config: { subject: `None ${tag}`, when: 'none' } },
        ],
      },
    }),
  );
  const errors: string[] = [];
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(`pageerror ${e.message}`));

  await page.goto(`/en/app/crm/workflows/${wf.id}`);
  const actions = page.getByTestId('workflow-action');
  await expect(actions).toHaveCount(3, NAV);
  const branch = actions.nth(0);
  const paths = branch.getByTestId('workflow-branch-path');
  await expect(paths).toHaveCount(2);
  await expect(paths.getByTestId('workflow-branch-path-field')).toHaveCount(0);
  // Pasa a "cada una con su propiedad": los caminos heredan la propiedad de la rama.
  await branch.getByTestId('workflow-branch-mode').selectOption('criteria');
  await expect(paths).toHaveCount(2);
  await expect(paths.nth(0).getByTestId('workflow-branch-path-field')).toHaveValue('city');
  await expect(paths.nth(1).getByTestId('workflow-branch-path-entity')).toHaveValue('contact');
  // Las acciones de abajo conservan su camino.
  await expect(actions.nth(1).getByLabel('Run when')).toHaveValue('path:p1');
  await expect(actions.nth(2).getByLabel('Run when')).toHaveValue('none');
  // El camino 2 mira el rubro de la empresa.
  await paths.nth(1).getByTestId('workflow-branch-path-entity').selectOption('company');
  await paths.nth(1).getByTestId('workflow-branch-path-field').fill('industry');
  await paths.nth(1).getByLabel('Value').fill(`Soft${tag}`);
  // Un tercer camino arranca sin propiedad; se agrega y se quita.
  await branch.getByTestId('workflow-add-branch-path').click();
  await expect(paths).toHaveCount(3);
  await expect(paths.nth(2).getByTestId('workflow-branch-path-field')).toHaveValue('');
  await paths.nth(2).getByTestId('workflow-branch-path-remove').click();
  await expect(paths).toHaveCount(2);
  await page.getByTestId('workflow-save').click();
  await expect(page.locator('.crm-savebar [role="status"][data-tone="ok"]').first()).toBeVisible(NAV);

  const saved = await ok<{ actions: Action[] }>(ctx.request.get(`/api/crm/workflows/${wf.id}`));
  const cfg = saved.actions[0].config as { mode: string; paths: Array<{ id: string; entity?: string; field?: string; op: string; value?: string }> };
  expect(cfg.mode).toBe('criteria');
  expect(cfg.paths.map((p) => [p.id, p.entity, p.field, p.op, p.value])).toEqual([
    ['p1', 'contact', 'city', 'equals', `Rosario${tag}`],
    ['p2', 'company', 'industry', 'equals', `Soft${tag}`],
  ]);
  expect(saved.actions[1].config.when).toBe('path:p1');
  expect(saved.actions[2].config.when).toBe('none');
  await page.reload();
  const reloaded = page.getByTestId('workflow-action').nth(0).getByTestId('workflow-branch-path');
  await expect(reloaded).toHaveCount(2, NAV);
  await expect(reloaded.nth(1).getByTestId('workflow-branch-path-entity')).toHaveValue('company');
  await expect(reloaded.nth(1).getByTestId('workflow-branch-path-field')).toHaveValue('industry');

  // Corre: cumple el camino 1 → solo la primera tarea; sin empresa ni ciudad → solo la de "ninguno".
  await ok(ctx.request.post('/api/crm/contacts', { data: { firstName: `Ro${tag}`, email: `ro-${tag}@criteria.test`, city: `Rosario${tag}` } }));
  await ok(ctx.request.post('/api/crm/contacts', { data: { firstName: `Ne${tag}`, email: `ne-${tag}@criteria.test`, city: 'Quito' } }));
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
        const label = `wf-criteria ${look} ${theme} ${phone ? 390 : 1280}`;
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
