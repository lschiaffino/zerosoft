import { expect, test, type APIRequestContext } from '@playwright/test';
import { PHONE, setTheme } from './responsive-audit';

/**
 * Flow › paso "Track: escribir en un documento" (como los Loops de Linear que
 * editan documentos): la primera corrida crea el documento del project y lo
 * suma a su lista; la segunda agrega al mismo documento. El panel del paso se
 * ve bien en claro y oscuro, a 1280 y 390, sin scroll lateral.
 */

const uid = () => Math.random().toString(36).slice(2, 8);
const SHOTS = process.env.E2E_SHOTS_DIR ?? (process.env.CI ? 'e2e-results/shots' : '');

async function ok<T>(res: ReturnType<APIRequestContext['post']>): Promise<T> {
  const r = await res;
  expect(r.ok(), await r.text()).toBeTruthy();
  return (await r.json()) as T;
}

async function seed(request: APIRequestContext) {
  const tag = uid();
  const plan = await ok<{ id: string }>(request.post('/api/track/plans', { data: { name: `Docs ${tag}` } }));
  const graph = {
    nodes: [
      { id: 't', type: 'trigger.manual', position: { x: 0, y: 0 }, config: { sample: '{}' } },
      {
        id: 'doc',
        type: 'app.track_document',
        position: { x: 0, y: 160 },
        config: { entityType: 'track_project', entityId: '{{trigger.projectId}}', title: `Status log ${tag}`, content: 'Now {{trigger.status}}', mode: 'doc_append' },
      },
    ],
    edges: [{ id: 'e1', source: 't', target: 'doc', sourceHandle: null }],
  };
  const flow = await ok<{ id: string }>(request.post('/api/flow/flows', { data: { name: `Doc log ${tag}`, graph } }));
  return { tag, plan, flowId: flow.id };
}

test.beforeEach(() => {
  test.slow();
});

test('el paso crea el documento del project y después agrega al mismo', async ({ request }) => {
  const s = await seed(request);
  type Run = { run: { status: string; steps: Array<{ nodeId: string; output: { created?: boolean; document?: { id: string } } | null }> } };
  const first = await ok<Run>(request.post(`/api/flow/flows/${s.flowId}/run`, { data: { input: { projectId: s.plan.id, status: 'planned' } } }));
  expect(first.run.status).toBe('success');
  const out = first.run.steps.find((x) => x.nodeId === 'doc')?.output;
  expect(out?.created).toBe(true);
  const second = await ok<Run>(request.post(`/api/flow/flows/${s.flowId}/run`, { data: { input: { projectId: s.plan.id, status: 'started' } } }));
  expect(second.run.steps.find((x) => x.nodeId === 'doc')?.output?.created).toBe(false);

  const docs = (await (await request.get(`/api/track/plans/${s.plan.id}/documents`)).json()) as { rows: Array<{ id: string; title: string }> };
  expect(docs.rows.map((d) => d.id)).toEqual([out!.document!.id]);
  const page = (await (await request.get(`/api/docs/pages/${out!.document!.id}`)).json()) as unknown;
  const text = JSON.stringify(page);
  expect(text).toContain('Now planned');
  expect(text).toContain('Now started');
});

test('el panel del paso en claro y oscuro, a 1280 y 390', async ({ page, context, baseURL }) => {
  const s = await seed(page.request);
  for (const theme of ['light', 'dark'] as const) {
    await setTheme(context, baseURL ?? '', theme);
    for (const size of [{ width: 1280, height: 860 }, PHONE]) {
      await page.setViewportSize(size);
      await page.goto(`/en/app/flow/${s.flowId}`);
      const node = page.locator('.react-flow__node[data-id="doc"]');
      const mode = page.locator('select#f-doc-mode');
      await expect(async () => {
        await node.click();
        await expect(mode).toBeVisible({ timeout: 1000 });
      }).toPass({ timeout: 30_000 });
      await expect(page.locator('select#f-doc-entityType')).toHaveValue('track_project');
      await expect(mode).toHaveValue('doc_append');
      const scroll = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(scroll).toBeLessThanOrEqual(1);
      if (SHOTS) await page.screenshot({ path: `${SHOTS}/track-flow-documents-${theme}-${size.width}.png` });
    }
  }
});
