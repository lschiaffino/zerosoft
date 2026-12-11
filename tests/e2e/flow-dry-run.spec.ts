import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { e2eDb } from './helpers/db';
import { PHONE, setTheme } from './responsive-audit';

/**
 * Flow › Test run › Dry run (como la prueba de los Loops de Linear): el flow
 * corre, pero sus acciones (acá, crear un issue en Track) solo muestran qué
 * harían. La corrida queda marcada en seco, el paso dice "Not run" y no se
 * crea nada. El diálogo y la corrida se ven bien en los cinco aspectos, claro
 * y oscuro, a 390 y 1280, sin scroll lateral.
 */

const uid = () => Math.random().toString(36).slice(2, 8);
const SHOTS = process.env.E2E_SHOTS_DIR ?? (process.env.CI ? 'e2e-results/shots' : '');
const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;
const WHO = 'flow-dry-run-looks@e2e.zerosoft.test';

async function ok<T>(res: ReturnType<APIRequestContext['post']>): Promise<T> {
  const r = await res;
  expect(r.ok(), await r.text()).toBeTruthy();
  return (await r.json()) as T;
}

/** Manual → crear issue en un team nuevo → set. */
async function seed(request: APIRequestContext) {
  const tag = uid();
  const team = await ok<{ id: string }>(request.post('/api/track/projects', { data: { name: `Dry ${tag}` } }));
  const graph = {
    nodes: [
      { id: 't', type: 'trigger.manual', position: { x: 0, y: 0 }, config: { sample: '{"name":"Ada"}' } },
      { id: 'issue', type: 'app.track_issue', position: { x: 0, y: 160 }, config: { projectId: team.id, title: 'Follow up {{trigger.name}}', priority: 'high' } },
      { id: 'end', type: 'data.set', position: { x: 0, y: 320 }, config: { fields: [{ key: 'done', value: 'yes' }] } },
    ],
    edges: [
      { id: 'e1', source: 't', target: 'issue', sourceHandle: null },
      { id: 'e2', source: 'issue', target: 'end', sourceHandle: null },
    ],
  };
  const flow = await ok<{ id: string }>(request.post('/api/flow/flows', { data: { name: `Dry run ${tag}`, graph } }));
  return { team, flowId: flow.id };
}

async function issueCount(request: APIRequestContext, teamId: string): Promise<number> {
  const res = await request.get(`/api/track/projects/${teamId}/issues`);
  expect(res.ok()).toBeTruthy();
  const body = (await res.json()) as unknown;
  return (Array.isArray(body) ? body : ((body as { issues?: unknown[] }).issues ?? [])).length;
}

async function dryRunFromEditor(page: Page, flowId: string) {
  await page.goto(`/en/app/flow/${flowId}`);
  await expect(page.locator('.react-flow__node').first()).toBeVisible();
  await page.locator('[data-tour="flow-test"]').click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  const dry = dialog.getByTestId('flow-test-dry-run');
  await dry.check();
  await expect(dry).toBeChecked();
  return dialog;
}

test.beforeEach(() => {
  test.slow();
});

test('correr en seco desde el editor: muestra qué haría y no crea nada', async ({ page }) => {
  const s = await seed(page.request);
  const dialog = await dryRunFromEditor(page, s.flowId);
  await dialog.locator('button[type="submit"]').click();
  await expect(dialog).toBeHidden({ timeout: 30_000 });
  await page.locator('#flow-tab-runs').click();
  await expect(page.getByTestId('flow-run-dry')).toBeVisible({ timeout: 15_000 });
  await expect(page.getByTestId('flow-step-dry')).toHaveCount(1);
  // El paso en seco muestra el título ya completado.
  await page.getByTestId('flow-step-dry').click();
  await expect(page.locator('.flow-step-io')).toContainText('Follow up Ada');
  expect(await issueCount(page.request, s.team.id)).toBe(0);

  // Esc cierra el diálogo sin correr.
  await page.locator('#flow-tab-editor').click();
  await page.locator('[data-tour="flow-test"]').click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toBeHidden();
  const runs = (await (await page.request.get(`/api/flow/runs?flow=${s.flowId}`)).json()) as { runs: Array<{ dryRun?: boolean }> };
  expect(runs.runs).toHaveLength(1);
});

test.describe('Correr en seco en los cinco aspectos', () => {
  test.describe.configure({ timeout: 300_000 });

  test('claro y oscuro, a 390 y 1280, sin scroll lateral', async ({ browser, baseURL }) => {
    const ctx0 = await browser.newContext({ baseURL });
    await ctx0.addCookies([{ name: 'zs_e2e_as', value: WHO, url: baseURL! }]);
    const req = ctx0.request;
    await req.get('/api/track/projects');
    const db = e2eDb();
    try {
      await db.execute({ sql: "UPDATE users SET onboarded_at = COALESCE(onboarded_at, datetime('now')) WHERE email = ?", args: [WHO] });
    } finally {
      db.close();
    }
    const s = await seed(req);
    // Una corrida en seco para mostrar en la pestaña de corridas.
    await ok(req.post(`/api/flow/flows/${s.flowId}/run`, { data: { input: { name: 'Ada' }, dryRun: true } }));

    const problems: string[] = [];
    try {
      for (const look of LOOKS) {
        expect((await req.put('/api/profile/look', { data: { look } })).ok()).toBeTruthy();
        for (const theme of ['light', 'dark'] as const) {
          for (const phone of [true, false]) {
            const ctx = await browser.newContext({
              baseURL,
              viewport: phone ? PHONE : { width: 1280, height: 860 },
              ...(phone ? { hasTouch: true, isMobile: true } : {}),
            });
            await ctx.addCookies([{ name: 'zs_e2e_as', value: WHO, url: baseURL! }]);
            await setTheme(ctx, baseURL!, theme);
            const page = await ctx.newPage();
            const width = phone ? PHONE.width : 1280;
            const dialog = await dryRunFromEditor(page, s.flowId);
            await expect(page.locator('html')).toHaveAttribute('data-look', look);
            const box = await dialog.getByTestId('flow-test-dry-run').boundingBox();
            if (!box || box.x < 0 || box.x + box.width > width + 1) problems.push(`${look} ${theme} ${width}: checkbox outside the viewport`);
            if (SHOTS) await page.screenshot({ path: `${SHOTS}/flow-dry-run-dialog-${look}-${theme}-${width}.png` });
            await page.keyboard.press('Escape');
            await page.locator('#flow-tab-runs').click();
            await expect(page.getByTestId('flow-run-dry')).toBeVisible({ timeout: 15_000 });
            const scroll = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
            if (scroll > 1) problems.push(`${look} ${theme} ${width}: horizontal scroll ${scroll}px`);
            if (SHOTS) await page.screenshot({ path: `${SHOTS}/flow-dry-run-runs-${look}-${theme}-${width}.png` });
            await ctx.close();
          }
        }
      }
    } finally {
      await req.put('/api/profile/look', { data: { look: 'current' } });
      await ctx0.close();
    }
    expect(problems, problems.join('\n')).toEqual([]);
  });
});
