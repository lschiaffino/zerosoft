import { expect, test, type APIRequestContext } from '@playwright/test';
import { PHONE, setTheme } from './responsive-audit';

/**
 * Flow arranca por cambios en projects, cycles e initiatives de Track (como
 * los triggers de Linear sobre esas entidades): un flow con trigger
 * track.project.status_changed, track.cycle.completed o
 * track.initiative.created corre con la entidad en los datos del trigger.
 */

const uid = () => Math.random().toString(36).slice(2, 8);
const SHOTS = process.env.E2E_SHOTS_DIR ?? (process.env.CI ? 'e2e-results/shots' : '');

type Run = { id: string; status: string; input: Record<string, unknown> };

async function ok<T>(res: ReturnType<APIRequestContext['post']>): Promise<T> {
  const r = await res;
  expect(r.ok(), await r.text()).toBeTruthy();
  return (await r.json()) as T;
}

async function makeFlow(request: APIRequestContext, name: string, event: string): Promise<string> {
  const graph = { nodes: [{ id: 't', type: 'trigger.event', position: { x: 0, y: 0 }, config: { event } }], edges: [] };
  const flow = await ok<{ id: string }>(request.post('/api/flow/flows', { data: { name, graph } }));
  await ok(request.patch(`/api/flow/flows/${flow.id}`, { data: { enabled: true } }));
  return flow.id;
}

async function runsOf(request: APIRequestContext, flowId: string): Promise<Run[]> {
  const res = await request.get(`/api/flow/runs?flow=${flowId}`);
  return res.ok() ? (((await res.json()) as { runs: Run[] }).runs ?? []) : [];
}

async function finishedRun(request: APIRequestContext, flowId: string): Promise<Run> {
  await expect.poll(async () => (await runsOf(request, flowId)).map((r) => r.status).join(','), { timeout: 30_000 }).toBe('success');
  return (await runsOf(request, flowId))[0];
}

test.beforeEach(() => {
  test.slow();
});

test('project, cycle e initiative disparan sus flows', async ({ request }) => {
  const tag = uid();
  const onStatus = await makeFlow(request, `Project status ${tag}`, 'track.project.status_changed');
  const onCycle = await makeFlow(request, `Cycle done ${tag}`, 'track.cycle.completed');
  const onInitiative = await makeFlow(request, `Initiative ${tag}`, 'track.initiative.created');

  const team = await ok<{ id: string }>(request.post('/api/track/projects', { data: { name: `Triggers ${tag}` } }));

  // Project: cambia de estado.
  const plan = await ok<{ id: string }>(request.post('/api/track/plans', { data: { name: `Launch ${tag}`, teamIds: [team.id] } }));
  expect(await runsOf(request, onStatus)).toHaveLength(0);
  await ok(request.patch(`/api/track/plans/${plan.id}`, { data: { status: 'in_progress' } }));
  const statusRun = await finishedRun(request, onStatus);
  expect(statusRun.input.project).toMatchObject({ id: plan.id, status: 'in_progress' });
  expect(statusRun.input.to).toMatchObject({ status: 'in_progress' });

  // Cycle: se completa.
  const cycle = await ok<{ id: string }>(
    request.post(`/api/track/projects/${team.id}/cycles`, { data: { name: `Sprint ${tag}`, startAt: '2026-01-01', endAt: '2026-01-14' } }),
  );
  await ok(request.post(`/api/track/cycles/${cycle.id}/complete`, { data: {} }));
  const cycleRun = await finishedRun(request, onCycle);
  expect(cycleRun.input.cycle).toMatchObject({ id: cycle.id });
  expect(cycleRun.input.team).toMatchObject({ id: team.id });

  // Initiative: se crea.
  const initiative = await ok<{ id: string }>(request.post('/api/track/initiatives', { data: { name: `Grow ${tag}` } }));
  const initiativeRun = await finishedRun(request, onInitiative);
  expect(initiativeRun.input.initiative).toMatchObject({ id: initiative.id });
});

test('el editor de Flow ofrece los eventos de Track', async ({ page, context, baseURL }) => {
  const id = await makeFlow(page.request, `Editor ${uid()}`, 'track.cycle.completed');
  for (const theme of ['light', 'dark'] as const) {
    await setTheme(context, baseURL ?? '', theme);
    for (const size of [{ width: 1280, height: 800 }, PHONE]) {
      await page.setViewportSize(size);
      await page.goto(`/en/app/flow/${id}`);
      const node = page.locator('.react-flow__node[data-id="t"]');
      const select = page.locator('select#f-t-event');
      await expect(async () => {
        await node.click();
        await expect(select).toBeVisible({ timeout: 1000 });
      }).toPass({ timeout: 20_000 });
      await expect(select).toHaveValue('track.cycle.completed');
      const values = await select.locator('option').evaluateAll((els) => els.map((e) => (e as HTMLOptionElement).value));
      for (const ev of ['track.project.created', 'track.project.status_changed', 'track.cycle.created', 'track.initiative.status_changed']) {
        expect(values).toContain(ev);
      }
      const scroll = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      expect(scroll).toBeLessThanOrEqual(1);
      if (SHOTS) await page.screenshot({ path: `${SHOTS}/track-flow-triggers-${theme}-${size.width}.png` });
    }
  }
  await page.request.delete(`/api/flow/flows/${id}`);
});
