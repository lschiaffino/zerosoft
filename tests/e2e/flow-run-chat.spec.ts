import { expect, test, type APIRequestContext, type BrowserContext, type Page } from '@playwright/test';
import { e2eDb } from './helpers/db';
import { PHONE, setTheme } from './responsive-audit';

/**
 * Una corrida de Flow como chat con su agente (como los Loops de Linear):
 * desde la lista de corridas del flow y desde el issue de Track donde se
 * disparó, se abre un panel con lo que hizo paso a paso (lo que le pidió el
 * flow al agente, su respuesta con herramientas, cada paso con su salida, la
 * espera de aprobación), en vivo mientras corre, y un campo para seguir la
 * conversación. Esc y el clic afuera lo cierran. Se ve bien en los cinco
 * aspectos, claro y oscuro, a 390 y 1280, sin scroll lateral.
 */

const uid = () => Math.random().toString(36).slice(2, 8);
const SHOTS = process.env.E2E_SHOTS_DIR ?? (process.env.CI ? 'e2e-results/shots' : '');
const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;
const WHO = 'flow-run-chat-looks@e2e.zerosoft.test';

async function ok<T>(res: ReturnType<APIRequestContext['post']>): Promise<T> {
  const r = await res;
  expect(r.ok(), await r.text()).toBeTruthy();
  return (await r.json()) as T;
}

async function sql(statement: string, args: Array<string | number | null> = []) {
  const db = e2eDb();
  try {
    return (await db.execute({ sql: statement, args })).rows as unknown as Array<Record<string, unknown>>;
  } finally {
    db.close();
  }
}

const graph = {
  nodes: [
    { id: 't', type: 'trigger.manual', position: { x: 0, y: 0 }, config: { sample: '{}' } },
    { id: 'notes', type: 'data.set', position: { x: 0, y: 160 }, config: { fields: [{ key: 'summary', value: 'Checked {{trigger.issue.identifier}}' }] } },
  ],
  edges: [{ id: 'e1', source: 't', target: 'notes', sourceHandle: null }],
};

/** Team con un issue y un flow manual habilitado; una corrida del flow sobre el issue (⌘K › Run flow…). */
async function seed(request: APIRequestContext) {
  const tag = uid();
  const team = await ok<{ id: string }>(request.post('/api/track/projects', { data: { name: `Loops ${tag}` } }));
  const issue = await ok<{ id: string; identifier: string }>(request.post(`/api/track/projects/${team.id}/issues`, { data: { title: `Login breaks on Safari ${tag}` } }));
  const flow = await ok<{ id: string }>(request.post('/api/flow/flows', { data: { name: `Triage loop ${tag}`, graph } }));
  await ok(request.patch(`/api/flow/flows/${flow.id}`, { data: { enabled: true } }));
  const started = await ok<{ runIds: string[] }>(request.post('/api/track/flows', { data: { flowId: flow.id, issueIds: [issue.id] } }));
  const runId = started.runIds[0];
  await expect
    .poll(async () => ((await (await request.get(`/api/flow/runs/${runId}`)).json()) as { run?: { status: string } }).run?.status, { timeout: 30_000 })
    .toBe('success');
  // Lo que haría un Loop con agente: le pide algo, responde con herramientas y espera una aprobación.
  const at = (s: number) => new Date(Date.now() + s * 1000).toISOString();
  const step = (node: string, type: string, status: string, input: unknown, output: unknown, s: number) =>
    sql(
      `INSERT INTO flow_steps (id, run_id, node_id, node_type, status, input, output, started_at, finished_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [crypto.randomUUID(), runId, node, type, status, JSON.stringify(input), JSON.stringify(output), at(s), at(s + 2)],
    );
  await step('agent', 'ai.agent', 'success', { message: `Triage ${issue.identifier} and set its priority.` }, {
    reply: 'It only fails on Safari 17 after the redirect. I set the priority to High and asked for a fix this cycle.',
    tools: ['track_update_issue', 'track_comment'],
    conversationId: 'none',
  }, 5);
  await step('approve', 'logic.approval', 'waiting', {}, { status: 'pending', to: ['lead@example.com'], subject: 'Ship the hotfix?', message: 'The fix is ready for review.' }, 9);
  return { tag, team, issue, flowId: flow.id, runId };
}

async function openFromIssue(page: Page, issueId: string, runId: string) {
  await page.goto(`/en/app/track/issues/${issueId}`, { waitUntil: 'networkidle' });
  const row = page.locator(`[data-testid="track-flow-run"][data-run-id="${runId}"]`);
  await expect(row).toBeVisible({ timeout: 60_000 });
  await row.click();
  const chat = page.getByTestId('flow-run-chat');
  await expect(chat).toBeVisible();
  await expect(chat.locator('[data-kind="agent"]')).toHaveCount(1, { timeout: 60_000 });
  return chat;
}

test.beforeEach(() => {
  test.slow();
});

test('desde la lista de corridas del flow, y en vivo mientras corre', async ({ page }) => {
  const s = await seed(page.request);
  await page.setViewportSize({ width: 1280, height: 860 });
  await page.goto(`/en/app/flow/${s.flowId}`);
  await page.locator('#flow-tab-runs').click();
  await page.getByTestId('flow-run-open-chat').click();
  const chat = page.getByTestId('flow-run-chat');
  await expect(chat).toBeVisible();
  await expect(chat.locator('[data-kind="agent"]')).toHaveCount(1);
  await expect(chat.locator('[data-kind="end"]')).toHaveCount(1);
  await page.keyboard.press('Escape');
  await expect(chat).toBeHidden();

  // Una corrida que sigue andando: se ve en vivo y se actualiza sola al terminar.
  await sql("UPDATE flow_runs SET status = 'running', finished_at = NULL WHERE id = ?", [s.runId]);
  await sql("UPDATE flow_steps SET status = 'running', output = NULL, finished_at = NULL WHERE run_id = ? AND node_id = 'agent'", [s.runId]);
  await page.getByTestId('flow-run-open-chat').click();
  await expect(chat.getByTestId('frc-live')).toBeVisible();
  await expect(chat.locator('[data-kind="agent"]')).toHaveAttribute('data-status', 'running');
  await expect(chat.getByTestId('frc-blocked')).toHaveAttribute('data-reason', 'running');
  await sql("UPDATE flow_steps SET status = 'success', output = ?, finished_at = ? WHERE run_id = ? AND node_id = 'agent'", [
    JSON.stringify({ reply: 'Done.', tools: [] }),
    new Date().toISOString(),
    s.runId,
  ]);
  await sql("UPDATE flow_runs SET status = 'success', finished_at = ? WHERE id = ?", [new Date().toISOString(), s.runId]);
  await expect(chat.getByTestId('frc-status')).toHaveAttribute('data-status', 'success', { timeout: 15_000 });
  await expect(chat.locator('[data-kind="agent"]')).toHaveAttribute('data-status', 'success');
  await expect(chat.getByTestId('frc-live')).toHaveCount(0);
  await expect(chat.getByTestId('frc-input')).toBeVisible();
});

test('desde el issue: ver lo que hizo el agente y seguir la conversación', async ({ page, context, baseURL }) => {
  await context.addCookies([{ name: 'flow_ai_fake', value: 'on', url: baseURL! }]);
  const s = await seed(page.request);
  await page.setViewportSize({ width: 1280, height: 860 });
  const chat = await openFromIssue(page, s.issue.id, s.runId);

  // Paso a paso: inicio con el issue, lo que pidió el flow, la respuesta, el paso y la aprobación.
  await expect(chat.locator('[data-kind="start"]')).toContainText(s.issue.identifier);
  await expect(chat.locator('[data-kind="prompt"]')).toHaveCount(1);
  await expect(chat.locator('[data-kind="step"]')).toHaveCount(1);
  await expect(chat.locator('[data-kind="approval"]')).toHaveAttribute('data-state', 'pending');
  await expect(chat.getByTestId('frc-status')).toHaveAttribute('data-status', 'success');

  // El paso se despliega con su salida.
  const toggle = chat.getByTestId('frc-step-toggle');
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  await expect(chat.locator('.frc-step-io pre')).toHaveCount(2);

  // Seguir la conversación: sin agente de Agents propio, responde la IA de Flow con la corrida como contexto.
  await expect(chat.getByTestId('frc-mode')).toHaveAttribute('data-mode', 'assistant');
  await chat.getByTestId('frc-input').fill('Why High and not Urgent?');
  await chat.getByTestId('frc-input').press('Enter');
  await expect(chat.locator('[data-kind="person"]:not([data-pending])')).toHaveCount(1, { timeout: 30_000 });
  await expect(chat.locator('[data-kind="reply"]:not([data-pending])')).toHaveCount(1);
  await expect(chat.getByTestId('frc-input')).toHaveValue('');

  // Esc cierra; el clic afuera (en el telón) también.
  await page.keyboard.press('Escape');
  await expect(chat).toBeHidden();
  await page.locator(`[data-testid="track-flow-run"][data-run-id="${s.runId}"]`).click();
  await expect(chat).toBeVisible();
  // Lo escrito sigue ahí al volver a abrir.
  await expect(chat.locator('[data-kind="reply"]')).toHaveCount(1);
  await page.mouse.click(10, 400);
  await expect(chat).toBeHidden();
});

test('otra persona del workspace ve los pasos sin los datos y no puede escribir', async ({ request, browser, baseURL }) => {
  const s = await seed(request);
  const tag = uid();
  const leo = `leo-chat-${tag}@darwin-e2e.io`;
  expect((await request.post('/api/teams/invites', { data: { emails: [leo], role: 'admin' } })).ok()).toBe(true);
  const token = String((await sql("SELECT token FROM team_invites WHERE email = ? AND status = 'pending'", [leo]))[0]?.token);
  const ctx = await browser.newContext({ baseURL, viewport: { width: 1280, height: 860 } });
  await ctx.addCookies([{ name: 'zs_e2e_as', value: leo, url: baseURL! }]);
  try {
    expect((await ctx.request.post('/api/teams/accept', { data: { token } })).ok()).toBe(true);
    await sql("UPDATE users SET onboarded_at = datetime('now') WHERE email = ?", [leo]);
    const res = await ctx.request.get(`/api/flow/runs/${s.runId}/chat`);
    expect(res.ok()).toBe(true);
    const body = JSON.stringify(await res.json());
    expect(body).not.toContain('Safari');
    expect(body).not.toContain(s.issue.identifier);
    const post = await ctx.request.post(`/api/flow/runs/${s.runId}/chat`, { data: { text: 'hi' } });
    expect(post.status()).toBe(403);
    const page = await ctx.newPage();
    const chat = await openFromIssue(page, s.issue.id, s.runId);
    await expect(chat.getByTestId('frc-hidden')).toBeVisible();
    await expect(chat.getByTestId('frc-blocked')).toHaveAttribute('data-reason', 'data_hidden');
    await expect(chat.getByTestId('frc-input')).toHaveCount(0);
  } finally {
    await ctx.close();
  }
});

test.describe('El chat de una corrida en los cinco aspectos', () => {
  test.describe.configure({ timeout: 400_000 });

  test('claro y oscuro, a 390 y 1280, sin scroll lateral', async ({ browser, baseURL }) => {
    const ctx0 = await browser.newContext({ baseURL });
    await ctx0.addCookies([{ name: 'zs_e2e_as', value: WHO, url: baseURL! }]);
    const req = ctx0.request;
    await req.get('/api/track/projects');
    await sql("UPDATE users SET onboarded_at = COALESCE(onboarded_at, datetime('now')) WHERE email = ?", [WHO]);
    const s = await seed(req);
    await sql(
      "INSERT INTO flow_run_messages (id, run_id, user_id, author_id, role, text, meta, created_at) SELECT ?, id, user_id, captured_by, 'person', ?, '{}', ? FROM flow_runs WHERE id = ?",
      [crypto.randomUUID(), 'Why High and not Urgent? It blocks every customer that signs in from an iPhone.', new Date(Date.now() + 20_000).toISOString(), s.runId],
    );
    await sql(
      "INSERT INTO flow_run_messages (id, run_id, user_id, author_id, role, text, meta, created_at) SELECT ?, id, user_id, NULL, 'agent', ?, '{}', ? FROM flow_runs WHERE id = ?",
      [crypto.randomUUID(), 'Only Safari 17 fails, about 4% of sign-ins this week. If that grows, raise it to Urgent.', new Date(Date.now() + 21_000).toISOString(), s.runId],
    );

    const problems: string[] = [];
    const check = async (page: Page, where: string) => {
      const chat = page.getByTestId('flow-run-chat');
      const box = await chat.boundingBox();
      const vw = page.viewportSize()!.width;
      if (!box || box.x < -1 || box.x + box.width > vw + 1) problems.push(`${where}: panel outside the viewport`);
      const overflow = await chat.evaluate((el) => {
        const scroller = el.querySelector('.frc-scroll') as HTMLElement | null;
        return scroller ? scroller.scrollWidth - scroller.clientWidth : 0;
      });
      if (overflow > 1) problems.push(`${where}: horizontal scroll inside the chat ${overflow}px`);
      const scroll = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      if (scroll > 1) problems.push(`${where}: horizontal scroll ${scroll}px`);
    };
    try {
      for (const look of LOOKS) {
        expect((await req.put('/api/profile/look', { data: { look } })).ok()).toBeTruthy();
        for (const theme of ['light', 'dark'] as const) {
          for (const phone of [true, false]) {
            const ctx: BrowserContext = await browser.newContext({
              baseURL,
              viewport: phone ? PHONE : { width: 1280, height: 860 },
              ...(phone ? { hasTouch: true, isMobile: true } : {}),
            });
            await ctx.addCookies([{ name: 'zs_e2e_as', value: WHO, url: baseURL! }]);
            await setTheme(ctx, baseURL!, theme);
            const page = await ctx.newPage();
            const width = phone ? PHONE.width : 1280;
            const chat = await openFromIssue(page, s.issue.id, s.runId);
            await expect(page.locator('html')).toHaveAttribute('data-look', look);
            await chat.getByTestId('frc-step-toggle').click();
            await check(page, `${look} ${theme} ${width}`);
            if (SHOTS) await page.screenshot({ path: `${SHOTS}/flow-run-chat-${look}-${theme}-${width}.png` });
            await page.keyboard.press('Escape');
            await expect(chat).toBeHidden();
            // La sección del issue, cerrada.
            const section = page.getByTestId('track-flow-runs');
            await section.scrollIntoViewIfNeeded();
            if (SHOTS) await section.screenshot({ path: `${SHOTS}/flow-run-chat-issue-${look}-${theme}-${width}.png` });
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
