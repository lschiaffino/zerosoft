import { expect, test, type APIRequestContext } from '@playwright/test';
import { PHONE, check, setTheme, settle } from './responsive-audit';

/**
 * Flow › paso "Crew: empezar una tarea" (las corridas programadas de Orca): una corrida del flow crea una tarea de
 * Crew con el corredor falso (CREW_RUNNER_FAKE=1) y el GitHub falso de Fleet (FLEET_FAKE=1), y la tarea termina como
 * una creada desde la app. El paso aparece en la paleta, elige el repo de Fleet y el modelo según el agente, y su
 * panel se ve bien en los cinco aspectos, claro y oscuro, a 1280 y 390. Sin textos visibles en los selectores.
 */
// Tres veces el tiempo de la config: 3 min con next start (CI) y más con next dev (E2E_DEV), que compila el editor.
test.slow();

const uid = () => Math.random().toString(36).slice(2, 8);
const SHOTS = process.env.E2E_SHOTS_DIR ?? (process.env.CI ? 'e2e-results/shots' : '');
const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;

async function ok<T>(res: Promise<import('@playwright/test').APIResponse>): Promise<T> {
  const r = await res;
  expect(r.ok(), `${r.url()} → ${r.status()} ${await r.text().catch(() => '')}`).toBe(true);
  return (await r.json()) as T;
}

/** Una cuenta de GitHub falsa en Fleet con `repo` elegido (la reusa si ya está). */
async function connect(request: APIRequestContext, repo = 'acme/web') {
  const { connections } = await ok<{ connections: Array<{ kind: string; selected: string[] }> }>(request.get('/api/fleet/connections'));
  if (connections.some((c) => c.kind === 'github' && c.selected.includes(repo))) return;
  await ok(request.post('/api/fleet/connections', { data: { kind: 'github', token: `fake-${uid()}`, repos: [repo] } }));
}

async function seed(request: APIRequestContext) {
  await connect(request);
  const tag = uid();
  const graph = {
    nodes: [
      { id: 't', type: 'trigger.manual', position: { x: 0, y: 0 }, config: { sample: '{}' } },
      {
        id: 'crew',
        type: 'app.crew_task',
        position: { x: 0, y: 160 },
        config: { repo: 'acme/web', title: `Nightly ${tag}`, prompt: 'Update {{trigger.dep}}', agent: 'claude-code', claudeModel: 'sonnet' },
      },
    ],
    edges: [{ id: 'e1', source: 't', target: 'crew', sourceHandle: null }],
  };
  const flow = await ok<{ id: string }>(request.post('/api/flow/flows', { data: { name: `Crew ${tag}`, graph } }));
  return { tag, flowId: flow.id };
}

test('una corrida del flow crea una tarea de Crew que termina', async ({ request }) => {
  const s = await seed(request);
  type Run = { run: { status: string; steps: Array<{ nodeId: string; output: { task?: { id: string; title: string; model: string; url: string; branch: string } } | null }> } };
  const run = await ok<Run>(request.post(`/api/flow/flows/${s.flowId}/run`, { data: { input: { dep: 'react' } } }));
  expect(run.run.status).toBe('success');
  const task = run.run.steps.find((x) => x.nodeId === 'crew')?.output?.task;
  expect(task).toMatchObject({ title: `Nightly ${s.tag}`, model: 'sonnet', url: `/app/crew/t/${task?.id}` });
  expect(task?.branch).toMatch(/^crew\//);
  // La tarea es la de siempre: termina con el corredor falso, es de quien editó el flow y no está compartida.
  type Detail = { task?: { status: string; prompt: string; mine: boolean; shared: boolean } };
  let detail: Detail['task'];
  await expect
    .poll(
      async () => {
        detail = ((await (await request.get(`/api/crew/tasks/${task!.id}`)).json()) as Detail).task;
        return detail?.status;
      },
      { timeout: 60_000 },
    )
    .toBe('done');
  expect(detail).toMatchObject({ prompt: 'Update react', mine: true, shared: false });
});

test('un repo que no está en Fleet hace fallar el paso con su código', async ({ request }) => {
  await connect(request);
  const graph = {
    nodes: [
      { id: 't', type: 'trigger.manual', position: { x: 0, y: 0 }, config: { sample: '{}' } },
      { id: 'crew', type: 'app.crew_task', position: { x: 0, y: 160 }, config: { repo: `nobody/${uid()}`, prompt: 'x' } },
    ],
    edges: [{ id: 'e1', source: 't', target: 'crew', sourceHandle: null }],
  };
  const flow = await ok<{ id: string }>(request.post('/api/flow/flows', { data: { name: `Crew bad ${uid()}`, graph } }));
  const r = await request.post(`/api/flow/flows/${flow.id}/run`, { data: { input: {} } });
  const body = (await r.json()) as { run?: { status: string; error?: string | null } };
  expect(body.run?.status).toBe('failed');
  expect(body.run?.error ?? '').toContain('crew_repo_not_connected');
});

test('el paso en la paleta y su panel en los cinco aspectos, claro y oscuro, a 1280 y 390', async ({ page, context, baseURL, request }) => {
  const s = await seed(request);
  const combos: Array<{ look: (typeof LOOKS)[number]; theme: 'light' | 'dark'; phone: boolean }> = [
    { look: 'current', theme: 'light', phone: false },
    { look: 'current', theme: 'dark', phone: false },
    ...LOOKS.map((look, i) => ({ look, theme: i % 2 ? ('dark' as const) : ('light' as const), phone: true })),
  ];
  try {
    for (const { look, theme, phone } of combos) {
      await ok(request.put('/api/profile/look', { data: { look } }));
      await setTheme(context, baseURL ?? '', theme);
      await page.setViewportSize(phone ? PHONE : { width: 1280, height: 860 });
      await page.goto(`/en/app/flow/${s.flowId}`, { waitUntil: 'domcontentloaded' });
      await expect(page.locator('html')).toHaveAttribute('data-look', look);
      // En la paleta (en el teléfono, detrás de "Agregar paso").
      const item = page.locator('.flow-palette-item[data-node-type="app.crew_task"]');
      const toggle = page.locator('.flow-palette-toggle');
      if (phone) {
        await expect(async () => {
          if ((await toggle.getAttribute('aria-expanded')) !== 'true') await toggle.click();
          await expect(item).toBeVisible({ timeout: 1000 });
        }).toPass({ timeout: 30_000 });
        await toggle.click();
        await expect(toggle).toHaveAttribute('aria-expanded', 'false');
      } else {
        await expect(item).toBeVisible();
      }
      const node = page.locator('.react-flow__node[data-id="crew"]');
      const repo = page.getByTestId('flow-crew-repo');
      await expect(async () => {
        await node.click();
        await expect(repo).toBeVisible({ timeout: 1000 });
      }).toPass({ timeout: 30_000 });
      await expect(repo).toHaveValue('acme/web');
      await expect(page.locator('select#f-crew-claudeModel')).toHaveValue('sonnet');
      await expect(page.locator('select#f-crew-codexEffort')).toHaveCount(0);
      await settle(page);
      await check(page, `crew-flow ${look} ${theme} ${phone ? 390 : 1280}`, { tap: phone });
      if (SHOTS) await page.screenshot({ path: `${SHOTS}/crew-flow-${look}-${theme}-${phone ? 390 : 1280}.png` });
    }
    // Cambiar el agente cambia la lista de modelos.
    await page.locator('select#f-crew-agent').selectOption('codex');
    await expect(page.locator('select#f-crew-codexEffort')).toHaveValue('agent_default');
    await expect(page.locator('select#f-crew-claudeModel')).toHaveCount(0);
  } finally {
    await request.put('/api/profile/look', { data: { look: 'current' } });
  }
});
