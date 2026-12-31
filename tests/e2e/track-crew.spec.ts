import { expect, test, type APIRequestContext, type Page } from '@playwright/test';

/**
 * Track → Crew: "Empezar en Crew" desde el menú del issue abre el diálogo de Crew lleno con el identificador, el
 * título y la descripción; la tarea queda unida al issue (link de vuelta en la tarea, panel Crew en el issue con el
 * estado y el PR). Accesos: un issue que no existe o de otro workspace da 404, al listar y al crear. Con el corredor
 * falso de Crew (CREW_RUNNER_FAKE=1) y el GitHub falso de Fleet (FLEET_FAKE=1). El panel en los cinco aspectos, claro
 * y oscuro, a 1280 y 390, sin scroll lateral. Sin textos visibles en los selectores: testids, roles y data-*.
 */
test.setTimeout(240_000);

const uid = () => Math.random().toString(36).slice(2, 8);
const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;

async function ok<T = Record<string, unknown>>(res: Promise<import('@playwright/test').APIResponse>): Promise<T> {
  const r = await res;
  expect(r.ok(), `${r.url()} → ${r.status()} ${await r.text().catch(() => '')}`).toBe(true);
  return (await r.json().catch(() => ({}))) as T;
}

/** Una cuenta de GitHub falsa en Fleet con acme/web elegido (la reusa si ya está). */
async function connect(request: APIRequestContext) {
  const { connections } = await ok<{ connections: Array<{ kind: string; selected: string[] }> }>(request.get('/api/fleet/connections'));
  if (connections.some((c) => c.kind === 'github' && c.selected.includes('acme/web'))) return;
  await ok(request.post('/api/fleet/connections', { data: { kind: 'github', token: `fake-${uid()}`, repos: ['acme/web'] } }));
}

async function newIssue(request: APIRequestContext) {
  const project = await ok<{ id: string }>(request.post('/api/track/projects', { data: { name: `Crew ${uid()}` } }));
  const title = `Fix the login redirect ${uid()}`;
  const created = await ok<{ id: string }>(request.post(`/api/track/projects/${project.id}/issues`, { data: { title } }));
  await ok(request.patch(`/api/track/issues/${created.id}`, { data: { description: [{ type: 'text', text: 'It loops after signing in.' }] } }));
  const issue = await ok<{ id: string; identifier: string }>(request.get(`/api/track/issues/${created.id}`));
  return { id: created.id, identifier: issue.identifier, title };
}

async function sideScroll(page: Page) {
  return page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
}

test('empezar en Crew desde el issue: diálogo lleno, link de vuelta, panel con estado y PR', async ({ page }) => {
  await page.goto('/en/app/crew', { waitUntil: 'domcontentloaded' });
  await connect(page.request);
  const issue = await newIssue(page.request);

  // Desde el menú del issue.
  await page.goto(`/en/app/track/issues/${issue.id}`, { waitUntil: 'networkidle' });
  await expect(page.getByTestId('track-issue-crew')).toHaveCount(0);
  await page.getByRole('button', { name: 'More actions' }).click();
  await page.getByTestId('track-start-crew').click();
  await expect(page).toHaveURL(/\/app\/crew\/tasks\?issue=/);

  // El diálogo viene lleno: identificador adelante en el título, la descripción en el pedido.
  const dialog = page.getByTestId('crew-new-dialog');
  await expect(dialog).toBeVisible();
  await expect(page.getByTestId('crew-from-issue')).toBeVisible();
  await expect(dialog.locator('input[name="title"]')).toHaveValue(`${issue.identifier} ${issue.title}`);
  await expect(page.getByTestId('crew-prompt')).toHaveValue(new RegExp(`^${issue.identifier}: [\\s\\S]*It loops after signing in\\.[\\s\\S]*/app/track/issues/${issue.id}$`));
  await page.getByTestId('crew-repo').selectOption('acme/web');
  await page.getByTestId('crew-start').click();
  await expect(page).toHaveURL(/\/app\/crew\/t\/[0-9a-f-]{36}$/);

  // La rama lleva el identificador (así la integración de GitHub de Track vincula el PR) y la tarea apunta al issue.
  await expect(page.getByTestId('crew-branch')).toContainText(`crew/${issue.identifier.toLowerCase()}-`);
  await expect(page.getByTestId('crew-track-issue')).toHaveAttribute('href', new RegExp(`/app/track/issues/${issue.identifier}$`));
  await expect(page.getByTestId('crew-status').first()).toHaveAttribute('data-status', 'done', { timeout: 30_000 });
  await page.getByTestId('crew-open-pr').click();
  await page.getByTestId('crew-pr-submit').click();
  await expect(page.getByTestId('crew-pr-link')).toBeVisible();

  // Vuelta al issue: el panel Crew con la tarea, su estado y el PR.
  await page.getByTestId('crew-track-issue').click();
  // Track redirige al link canónico del issue (/app/track/issue/<id>/<slug>).
  await expect(page).toHaveURL(new RegExp(`/app/track/issues?/${issue.identifier}(/|$)`));
  const panel = page.getByTestId('track-issue-crew');
  await expect(panel.getByTestId('track-crew-task')).toHaveCount(1);
  await expect(panel.getByTestId('track-crew-task')).toHaveAttribute('data-status', 'done');
  await expect(panel.getByTestId('track-crew-pr')).toHaveAttribute('href', /^https:\/\/github\.com\/acme\/web\/pull\/\d+$/);

  // "Nueva tarea" del panel vuelve a abrir el diálogo lleno; cerrarlo con Esc lo deja en blanco para la próxima.
  await panel.getByTestId('track-crew-new').click();
  await expect(page.getByTestId('crew-new-dialog')).toBeVisible();
  await expect(page.getByTestId('crew-from-issue')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('crew-new-dialog')).toBeHidden();
  await page.getByTestId('crew-new').click();
  await expect(page.getByTestId('crew-from-issue')).toHaveCount(0);
  await expect(page.getByTestId('crew-prompt')).toHaveValue('');
});

test('accesos: issue inexistente o de otro workspace da 404 al listar y al crear', async ({ page, browser, baseURL }) => {
  await page.goto('/en/app/crew', { waitUntil: 'domcontentloaded' });
  await connect(page.request);
  const issue = await newIssue(page.request);
  const listed = await ok<{ tasks: Array<{ trackIssueId: string }> }>(page.request.get(`/api/crew/tasks?issue=${issue.identifier}`));
  expect(listed.tasks.every((x) => x.trackIssueId === issue.id)).toBe(true);
  expect((await page.request.get('/api/crew/tasks?issue=NOPE-999999')).status()).toBe(404);
  expect((await page.request.post('/api/crew/tasks', { data: { repo: 'acme/web', prompt: 'x', trackIssueId: 'NOPE-999999' } })).status()).toBe(404);
  // Una persona de otro workspace no lista ni crea tareas sobre el issue, ni ve su prellenado.
  const ctx = await browser.newContext({ baseURL });
  await ctx.addCookies([{ name: 'zs_e2e_as', value: `crew-out-${uid()}@darwin-e2e.io`, url: baseURL! }]);
  const other = await ctx.newPage();
  try {
    await ok(other.request.post('/api/onboarding', { data: { kind: 'full', mode: 'team', name: 'Crew out', locale: 'en' } }));
    await connect(other.request);
    // Su propia lista anda (Crew abierto para esa persona): el 404 de abajo es por el issue, no por falta de acceso.
    await ok(other.request.get('/api/crew/tasks'));
    expect((await other.request.get(`/api/crew/tasks?issue=${issue.id}`)).status()).toBe(404);
    expect((await other.request.post('/api/crew/tasks', { data: { repo: 'acme/web', prompt: 'x', trackIssueId: issue.id } })).status()).toBe(404);
    await other.goto(`/en/app/crew?issue=${issue.id}`, { waitUntil: 'networkidle' });
    await expect(other.getByTestId('crew-from-issue')).toHaveCount(0);
  } finally {
    await ctx.close();
  }
});

test('panel Crew del issue en los cinco aspectos, claro y oscuro, 1280 y 390', async ({ page, baseURL }) => {
  await page.goto('/en/app/crew', { waitUntil: 'domcontentloaded' });
  await connect(page.request);
  const issue = await newIssue(page.request);
  const { task } = await ok<{ task: { id: string } }>(
    page.request.post('/api/crew/tasks', { data: { repo: 'acme/web', prompt: 'A long prompt for a long title', trackIssueId: issue.id, title: `${issue.identifier} ${'a very long title '.repeat(6)}` } }),
  );
  await expect
    .poll(async () => ((await (await page.request.get(`/api/crew/tasks/${task.id}`)).json()) as { task?: { status: string } }).task?.status, { timeout: 30_000 })
    .toBe('done');
  try {
    for (const look of LOOKS) {
      await ok(page.request.put('/api/profile/look', { data: { look } }));
      for (const theme of ['light', 'dark'] as const) {
        await page.context().addCookies([{ name: 'zs_theme', value: theme, url: baseURL! }]);
        for (const size of [{ width: 1280, height: 860 }, { width: 390, height: 844 }]) {
          const where = `${look} ${theme} ${size.width}`;
          await page.setViewportSize(size);
          await page.goto(`/en/app/track/issues/${issue.id}`, { waitUntil: 'networkidle' });
          await expect(page.locator('html'), where).toHaveAttribute('data-look', look);
          const panel = page.getByTestId('track-issue-crew');
          await expect(panel, where).toBeVisible();
          await panel.scrollIntoViewIfNeeded();
          expect(await sideScroll(page), `${where}: scroll lateral`).toBeLessThanOrEqual(1);
          // El título largo se corta con puntos suspensivos dentro de su fila; el estado no se sale.
          const row = panel.getByTestId('track-crew-task');
          const [rowBox, statusBox] = await Promise.all([row.boundingBox(), panel.getByTestId('track-crew-status').boundingBox()]);
          expect(statusBox!.x + statusBox!.width, `${where}: el estado se sale`).toBeLessThanOrEqual(rowBox!.x + rowBox!.width + 1);
          // La sesión abierta (rondas, salida y caja para responder) entra en la fila, sin scroll lateral.
          await panel.getByTestId('track-crew-session-toggle').click();
          const session = panel.getByTestId('track-crew-session');
          await expect(session, where).toHaveAttribute('data-state', 'ready');
          const reply = session.getByTestId('track-crew-reply');
          await expect(reply, where).toBeVisible();
          const replyBox = await reply.boundingBox();
          expect(replyBox!.x + replyBox!.width, `${where}: la respuesta se sale`).toBeLessThanOrEqual(rowBox!.x + rowBox!.width + 1);
          expect(await sideScroll(page), `${where}: scroll lateral con la sesión`).toBeLessThanOrEqual(1);
          if (process.env.TRACK_CREW_SHOTS) {
            await session.scrollIntoViewIfNeeded();
            await page.screenshot({ path: `${process.env.TRACK_CREW_SHOTS}/session-${look}-${theme}-${size.width}.png` });
          }
        }
      }
    }
  } finally {
    await page.request.put('/api/profile/look', { data: { look: 'current' } });
    await page.context().addCookies([{ name: 'zs_theme', value: 'light', url: baseURL! }]);
  }
});

test('sesión del agente desde el issue: rondas, salida, responderle, PR y Esc', async ({ page }) => {
  await page.goto('/en/app/crew', { waitUntil: 'domcontentloaded' });
  await connect(page.request);
  const issue = await newIssue(page.request);
  const { task } = await ok<{ task: { id: string } }>(page.request.post('/api/crew/tasks', { data: { repo: 'acme/web', trackIssueId: issue.id } }));
  await expect
    .poll(async () => ((await (await page.request.get(`/api/crew/tasks/${task.id}`)).json()) as { task?: { status: string } }).task?.status, { timeout: 30_000 })
    .toBe('done');

  await page.setViewportSize({ width: 1280, height: 860 });
  await page.goto(`/en/app/track/issues/${issue.id}`, { waitUntil: 'networkidle' });
  const panel = page.getByTestId('track-issue-crew');
  const toggle = panel.getByTestId('track-crew-session-toggle');
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  const session = panel.getByTestId('track-crew-session');
  await expect(session).toHaveAttribute('data-state', 'ready');
  // Una ronda (el pedido que salió del issue), terminada, con la salida del agente a la vista.
  await expect(session.getByTestId('track-crew-turn')).toHaveCount(1);
  await expect(session.getByTestId('track-crew-turn')).toHaveAttribute('data-status', 'done');
  await expect(session.getByTestId('track-crew-session-log')).not.toBeEmpty();

  // Responderle al agente desde el issue: vuelve a correr en la misma rama y la sesión suma la ronda.
  const send = session.getByTestId('track-crew-reply-send');
  await expect(send).toBeDisabled();
  await session.getByTestId('track-crew-reply-input').fill('Add a test for the redirect too.');
  await session.getByTestId('track-crew-reply-input').press('ControlOrMeta+Enter');
  await expect(session.getByTestId('track-crew-turn')).toHaveCount(2);
  await expect(session.getByTestId('track-crew-turn').last()).toHaveAttribute('data-current', 'true');
  // Mientras corre no hay caja para responder; al terminar (el panel la sigue en vivo) vuelve.
  await expect(session.getByTestId('track-crew-turn').last()).toHaveAttribute('data-status', 'done', { timeout: 30_000 });
  await expect(session.getByTestId('track-crew-reply-input')).toBeVisible();
  await expect(session.getByTestId('track-crew-reply-input')).toHaveValue('');
  const after = await ok<{ task: { round: number; branch: string } }>(page.request.get(`/api/crew/tasks/${task.id}`));
  expect(after.task.round).toBe(1);

  // El PR se abre desde la sesión y aparece en la fila sin recargar.
  await session.getByTestId('track-crew-session-open-pr').click();
  await expect(panel.getByTestId('track-crew-pr')).toHaveAttribute('href', /^https:\/\/github\.com\/acme\/web\/pull\/\d+$/);
  await expect(session.getByTestId('track-crew-session-open-pr')).toHaveCount(0);

  // Esc dentro de la sesión la cierra y deja el foco en su botón, sin salir del issue.
  await session.getByTestId('track-crew-reply-input').focus();
  await page.keyboard.press('Escape');
  await expect(panel.getByTestId('track-crew-session')).toHaveCount(0);
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await expect(toggle).toBeFocused();
  await expect(page).toHaveURL(new RegExp(`/app/track/issues?/`));

  // Una tarea de otra persona no se ve ni se responde desde acá: el seguimiento es solo de quien la creó.
  expect((await page.request.post(`/api/crew/tasks/00000000-0000-4000-8000-000000000000/follow-up`, { data: { prompt: 'x' } })).status()).toBe(404);
});

type IssueState = { assignee_id: string | null; status_category: string | null; project_id: string };

test('delegar el issue a Crew desde la propiedad Agente: arranca la tarea, asigna y pasa a en curso', async ({ page, baseURL }) => {
  await page.goto('/en/app/crew', { waitUntil: 'domcontentloaded' });
  await connect(page.request);
  const issue = await newIssue(page.request);
  const before = await ok<IssueState>(page.request.get(`/api/track/issues/${issue.id}`));
  expect(before.assignee_id).toBeNull();
  expect(before.status_category).not.toBe('in_progress');

  await page.setViewportSize({ width: 1280, height: 860 });
  await page.goto(`/en/app/track/issues/${issue.id}`, { waitUntil: 'networkidle' });
  await expect(page.getByTestId('track-issue-crew')).toHaveCount(0);
  const trigger = page.getByTestId('track-agent-trigger');
  const option = page.locator('[data-testid="track-agent-crew-option"][data-repo="acme/web"]');
  await trigger.click();
  await expect(option).toBeVisible();
  await expect(option).toHaveAttribute('role', 'menuitemradio');
  // Esc cierra el menú sin delegar.
  await page.keyboard.press('Escape');
  await expect(option).toBeHidden();
  await expect(page.getByTestId('track-issue-crew')).toHaveCount(0);
  await trigger.click();
  await option.click();
  await expect(option).toBeHidden();

  // La tarea sale del issue sin pasar por el diálogo de Crew, con el identificador en el título y la rama.
  const panel = page.getByTestId('track-issue-crew');
  await expect(panel.getByTestId('track-crew-task')).toHaveCount(1);
  const { tasks } = await ok<{ tasks: Array<{ id: string; branch: string; title: string; prompt: string; repo: string; status: string }> }>(
    page.request.get(`/api/crew/tasks?issue=${issue.id}`),
  );
  expect(tasks).toHaveLength(1);
  expect(tasks[0].repo).toBe('acme/web');
  expect(tasks[0].title).toBe(`${issue.identifier} ${issue.title}`);
  expect(tasks[0].prompt).toContain('It loops after signing in.');
  expect(tasks[0].branch.startsWith(`crew/${issue.identifier.toLowerCase()}-`)).toBe(true);

  // El issue quedó asignado a quien delegó y en curso, y la página lo muestra sin recargar.
  const after = await ok<IssueState>(page.request.get(`/api/track/issues/${issue.id}`));
  expect(after.assignee_id).toBeTruthy();
  expect(after.status_category).toBe('in_progress');
  await expect(page.getByTestId('track-side-assignee')).not.toHaveClass(/is-empty/);
  // Mientras la tarea no terminó (el corredor falso la cierra al leerla), la propiedad Agente muestra Crew en ese repo.
  if (tasks[0].status !== 'done') await expect(page.getByTestId('track-agent-trigger')).toHaveAttribute('data-crew', 'acme/web');
  await expect
    .poll(async () => ((await (await page.request.get(`/api/crew/tasks/${tasks[0].id}`)).json()) as { task?: { status: string } }).task?.status, { timeout: 30_000 })
    .toBe('done');
  // El panel la sigue sondeando mientras corre: llega a "hecha" sin recargar y la propiedad vuelve a quedar libre.
  await expect(panel.getByTestId('track-crew-task')).toHaveAttribute('data-status', 'done', { timeout: 30_000 });
  await expect(page.getByTestId('track-agent-trigger')).not.toHaveAttribute('data-crew', /.+/);

  // Un issue terminado no vuelve a "en curso" al delegarlo otra vez, y su responsable no cambia.
  const { rows: statuses } = await ok<{ rows: Array<{ id: string; category: string }> }>(page.request.get(`/api/track/projects/${after.project_id}/statuses`));
  const done = statuses.find((s) => s.category === 'done')!;
  await ok(page.request.patch(`/api/track/issues/${issue.id}`, { data: { statusId: done.id } }));
  await ok(page.request.post('/api/crew/tasks', { data: { repo: 'acme/web', trackIssueId: issue.id } }));
  const still = await ok<IssueState>(page.request.get(`/api/track/issues/${issue.id}`));
  expect(still.status_category).toBe('done');
  expect(still.assignee_id).toBe(after.assignee_id);

  // Sin pedido y sin issue no hay tarea.
  expect((await page.request.post('/api/crew/tasks', { data: { repo: 'acme/web' } })).status()).toBe(400);

  // El menú en los cinco aspectos, claro y oscuro, a 1280 y 390: la opción de Crew entra y no hay scroll lateral.
  try {
    for (const look of LOOKS) {
      await ok(page.request.put('/api/profile/look', { data: { look } }));
      for (const theme of ['light', 'dark'] as const) {
        await page.context().addCookies([{ name: 'zs_theme', value: theme, url: baseURL! }]);
        for (const size of [{ width: 1280, height: 860 }, { width: 390, height: 844 }]) {
          const where = `${look} ${theme} ${size.width}`;
          await page.setViewportSize(size);
          await page.goto(`/en/app/track/issues/${issue.id}`, { waitUntil: 'networkidle' });
          await expect(page.locator('html'), where).toHaveAttribute('data-look', look);
          await trigger.scrollIntoViewIfNeeded();
          await trigger.click();
          await expect(option, where).toBeVisible();
          const box = await option.boundingBox();
          expect(box!.x + box!.width, `${where}: la opción se sale`).toBeLessThanOrEqual(size.width);
          expect(await sideScroll(page), `${where}: scroll lateral`).toBeLessThanOrEqual(1);
          await page.keyboard.press('Escape');
          await expect(option, where).toBeHidden();
        }
      }
    }
  } finally {
    await page.request.put('/api/profile/look', { data: { look: 'current' } });
    await page.context().addCookies([{ name: 'zs_theme', value: 'light', url: baseURL! }]);
  }
});
