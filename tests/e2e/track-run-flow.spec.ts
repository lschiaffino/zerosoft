import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { e2eDb } from './helpers/db';
import { PHONE, setTheme } from './responsive-audit';

/**
 * ⌘K › Run flow… (como los Loops de Linear sobre una selección): con dos
 * issues elegidos con X, la paleta lista los flows que se pueden correr
 * (manual o de issue creado/cambiado, habilitados) y elegir uno arranca una
 * corrida por issue, con el issue en los datos del trigger. Esc cierra sin
 * correr nada. En el issue abierto, la página de la paleta se ve bien en los
 * cinco aspectos, claro y oscuro, a 390 y 1280, sin scroll lateral.
 */

const uid = () => Math.random().toString(36).slice(2, 8);
const SHOTS = process.env.E2E_SHOTS_DIR ?? (process.env.CI ? 'e2e-results/shots' : '');
const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;
const WHO = 'track-run-flow-looks@e2e.zerosoft.test';

type Issue = { id: string; identifier: string; title: string };
type Run = { id: string; status: string; input: { issue?: { identifier?: string }; event?: { manual?: boolean } } };

async function ok<T>(res: ReturnType<APIRequestContext['post']>): Promise<T> {
  const r = await res;
  expect(r.ok(), await r.text()).toBeTruthy();
  return (await r.json()) as T;
}

async function makeFlow(request: APIRequestContext, name: string, graph: unknown, enabled = true): Promise<string> {
  const flow = await ok<{ id: string }>(request.post('/api/flow/flows', { data: { name, graph } }));
  if (enabled) await ok(request.patch(`/api/flow/flows/${flow.id}`, { data: { enabled: true } }));
  return flow.id;
}

const manualGraph = { nodes: [{ id: 't', type: 'trigger.manual', position: { x: 0, y: 0 }, config: { sample: '{}' } }], edges: [] };
const eventGraph = (event: string) => ({ nodes: [{ id: 't', type: 'trigger.event', position: { x: 0, y: 0 }, config: { event } }], edges: [] });

async function seed(request: APIRequestContext) {
  const tag = uid();
  const team = await ok<{ id: string }>(request.post('/api/track/projects', { data: { name: `Flows ${tag}` } }));
  const mk = (title: string) => ok<Issue>(request.post(`/api/track/projects/${team.id}/issues`, { data: { title: `${title} ${tag}` } }));
  const a = await mk('Summarize');
  const b = await mk('Label');
  return { tag, team, a, b };
}

async function runsOf(request: APIRequestContext, flowId: string): Promise<Run[]> {
  const res = await request.get(`/api/flow/runs?flow=${flowId}`);
  return res.ok() ? (((await res.json()) as { runs: Run[] }).runs ?? []) : [];
}

async function openRunFlowPage(page: Page) {
  await page.keyboard.press('ControlOrMeta+k');
  const palette = page.locator('.cmdk');
  await expect(palette).toBeVisible();
  await page.locator('.cmdk-input').fill('flow');
  await palette.locator('[data-action="run-flow"]').click();
  return palette;
}

test.beforeEach(() => {
  test.slow();
});

test('elegir issues y correr un flow: una corrida por issue', async ({ page, request }) => {
  const s = await seed(request);
  const flowId = await makeFlow(request, `Triage ${s.tag}`, manualGraph);
  const onUpdate = await makeFlow(request, `On update ${s.tag}`, eventGraph('issue.updated'));
  const off = await makeFlow(request, `Off ${s.tag}`, manualGraph, false);
  const onStatus = await makeFlow(request, `On status ${s.tag}`, eventGraph('issue.status_changed'));

  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(`/en/app/track/team/${s.team.id}`, { waitUntil: 'networkidle' });
  await page.locator(`tr[data-issue-key="${s.a.id}"]`).hover();
  await page.keyboard.press('x');
  await page.locator(`tr[data-issue-key="${s.b.id}"]`).hover();
  await page.keyboard.press('x');
  await page.mouse.move(5, 5);

  // Esc en la página de flows: cierra sin correr nada.
  let palette = await openRunFlowPage(page);
  await expect(palette.locator(`[data-action="run-flow:${flowId}"]`)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(palette).toBeHidden();
  expect(await runsOf(request, flowId)).toHaveLength(0);

  palette = await openRunFlowPage(page);
  await expect(palette.locator(`[data-action="run-flow:${flowId}"]`)).toBeVisible();
  await expect(palette.locator(`[data-action="run-flow:${onUpdate}"]`)).toBeVisible();
  // Deshabilitados o con un trigger que no es de un issue elegido: no aparecen.
  await expect(palette.locator(`[data-action="run-flow:${off}"]`)).toHaveCount(0);
  await expect(palette.locator(`[data-action="run-flow:${onStatus}"]`)).toHaveCount(0);
  // Buscar por nombre deja solo el que coincide.
  await page.locator('.cmdk-input').fill(`Triage ${s.tag}`);
  await expect(palette.locator(`[data-action="run-flow:${onUpdate}"]`)).toHaveCount(0);
  await palette.locator(`[data-action="run-flow:${flowId}"]`).click();
  await expect(palette).toBeHidden();
  await expect(page.getByTestId('track-notice')).toBeVisible();

  await expect.poll(async () => (await runsOf(request, flowId)).length, { timeout: 20_000 }).toBe(2);
  const runs = await runsOf(request, flowId);
  expect(runs.map((r) => r.input.issue?.identifier).sort()).toEqual([s.a.identifier, s.b.identifier].sort());
  expect(runs.every((r) => r.input.event?.manual === true)).toBe(true);
  await expect.poll(async () => (await runsOf(request, flowId)).map((r) => r.status).sort(), { timeout: 30_000 }).toEqual(['success', 'success']);
  expect(await runsOf(request, onUpdate)).toHaveLength(0);
});

test.describe('Run flow en los cinco aspectos', () => {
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
    const flowId = await makeFlow(req, `Weekly summary ${s.tag}`, manualGraph);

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
            await page.goto(`/en/app/track/issues/${s.a.id}`, { waitUntil: 'networkidle' });
            await expect(page.locator('html')).toHaveAttribute('data-look', look);
            const palette = await openRunFlowPage(page);
            const option = palette.locator(`[data-action="run-flow:${flowId}"]`);
            await expect(option).toBeVisible();
            const box = await option.boundingBox();
            const width = phone ? PHONE.width : 1280;
            if (!box || box.x < 0 || box.x + box.width > width + 1) problems.push(`${look} ${theme} ${width}: option outside the viewport`);
            const scroll = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
            if (scroll > 1) problems.push(`${look} ${theme} ${width}: horizontal scroll ${scroll}px`);
            if (SHOTS) await page.screenshot({ path: `${SHOTS}/track-run-flow-${look}-${theme}-${width}.png` });
            await page.keyboard.press('Escape');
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
