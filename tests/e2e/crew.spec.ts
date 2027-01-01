import { expect, test, type APIRequestContext, type Browser, type BrowserContext } from '@playwright/test';
import { e2eDb } from './helpers/db';
import { PHONE, check, setTheme, settle } from './responsive-audit';

/**
 * Crew: tareas de agentes de código con el corredor falso (CREW_RUNNER_FAKE=1: sin VM ni modelo, deja un cambio en
 * README.md en ~2,5 s) y el GitHub falso de Fleet (FLEET_FAKE=1). Recorre crear desde el diálogo, la terminal en vivo,
 * el diff, abrir el PR, compartir, renombrar y borrar; una tarea que falla; la privacidad entre dos personas del
 * mismo workspace; y todas las pantallas en los cinco aspectos, claro y oscuro, a 1280 y 390.
 * Sin textos visibles en los selectores: testids, roles y atributos data-*.
 */
test.setTimeout(180_000);

const uid = () => Math.random().toString(36).slice(2, 8);
const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;

async function ok<T = Record<string, unknown>>(res: Promise<import('@playwright/test').APIResponse>): Promise<T> {
  const r = await res;
  expect(r.ok(), `${r.url()} → ${r.status()} ${await r.text().catch(() => '')}`).toBe(true);
  return (await r.json().catch(() => ({}))) as T;
}

async function sql(statement: string, args: Array<string | number | null> = []) {
  const db = e2eDb();
  try {
    return (await db.execute({ sql: statement, args })).rows as unknown as Array<Record<string, unknown>>;
  } finally {
    db.close();
  }
}

/** Una cuenta de GitHub falsa en Fleet con `repo` elegido (la reusa si ya está). */
async function connect(request: APIRequestContext, repo = 'acme/web') {
  const { connections } = await ok<{ connections: Array<{ kind: string; selected: string[] }> }>(request.get('/api/fleet/connections'));
  if (connections.some((c) => c.kind === 'github' && c.selected.includes(repo))) return;
  await ok(request.post('/api/fleet/connections', { data: { kind: 'github', token: `fake-${uid()}`, repos: [repo] } }));
}

async function createTask(request: APIRequestContext, data: { title?: string; prompt: string; repo?: string }) {
  const { task } = await ok<{ task: { id: string; status: string } }>(request.post('/api/crew/tasks', { data: { repo: 'acme/web', ...data } }));
  return task;
}

async function waitDone(request: APIRequestContext, id: string, status = 'done') {
  await expect
    .poll(async () => ((await (await request.get(`/api/crew/tasks/${id}`)).json()) as { task?: { status: string } }).task?.status, { timeout: 30_000 })
    .toBe(status);
}

/** Otra persona del workspace demo con todas las apps. */
async function member(browser: Browser, baseURL: string): Promise<BrowserContext> {
  const email = `crew-${uid()}@darwin-e2e.io`;
  const ctx = await browser.newContext({ baseURL });
  await ctx.addCookies([{ name: 'zs_e2e_as', value: email, url: baseURL }]);
  const p = await ctx.newPage();
  await p.goto('/en/app', { waitUntil: 'domcontentloaded' });
  await p.close();
  const id = String((await sql('SELECT id FROM users WHERE email = ?', [email]))[0].id);
  let team = (await sql("SELECT id FROM teams WHERE owner_id = 'demo' ORDER BY created_at, id LIMIT 1"))[0]?.id as string | undefined;
  if (!team) {
    team = `team-${uid()}`;
    await sql("INSERT INTO teams (id, name, owner_id) VALUES (?, 'Demo team', 'demo')", [team]);
  }
  await sql("UPDATE users SET onboarded_at = datetime('now'), active_team_id = ? WHERE id = ?", [team, id]);
  await sql("INSERT INTO team_members (team_id, user_id, role, apps) VALUES (?, ?, 'member', '*')", [team, id]);
  return ctx;
}

test('crear desde el diálogo, ver la terminal y el diff, abrir el PR, compartir, renombrar y borrar', async ({ page }) => {
  await page.goto('/en/app/crew/tasks', { waitUntil: 'domcontentloaded' });
  await connect(page.request);
  await page.goto('/en/app/crew/tasks?new=1', { waitUntil: 'networkidle' });
  const dialog = page.getByTestId('crew-new-dialog');
  await expect(dialog).toBeVisible();
  // Esc cierra el diálogo; ?new=1 lo vuelve a abrir.
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await page.getByTestId('crew-new').click();
  await expect(dialog).toBeVisible();
  await page.getByTestId('crew-repo').selectOption('acme/web');
  const title = `Crew flow ${uid()}`;
  await dialog.locator('input[name="title"]').fill(title);
  await page.getByTestId('crew-prompt').fill('Add a getting started section to the README.');
  await page.getByTestId('crew-start').click();
  await expect(page).toHaveURL(/\/app\/crew\/t\/[0-9a-f-]{36}$/);
  const id = page.url().split('/').pop()!;

  // Rama propia crew/… desde la rama por defecto; la terminal muestra la salida y la tarea termina.
  await expect(page.getByTestId('crew-branch')).toContainText('main → crew/crew-flow-');
  await expect(page.getByTestId('crew-terminal')).toContainText('Agent exited with code 0', { timeout: 30_000 });
  await expect(page.getByTestId('crew-status').first()).toHaveAttribute('data-status', 'done', { timeout: 30_000 });

  // Diff archivo por archivo.
  await page.getByTestId('crew-tab-changes').click();
  await expect(page.getByTestId('crew-diff-file')).toHaveCount(1);
  await expect(page.getByTestId('crew-diff-file')).toContainText('README.md');

  // PR con la cuenta de GitHub de la persona: primero el diálogo con título y descripción (Esc lo cierra sin abrir nada).
  await page.getByTestId('crew-open-pr').click();
  const prDialog = page.getByTestId('crew-pr-dialog');
  await expect(prDialog).toBeVisible();
  await expect(page.getByTestId('crew-pr-title')).toHaveValue(title);
  await expect(page.getByTestId('crew-pr-body')).toHaveValue('Add a getting started section to the README.');
  await page.keyboard.press('Escape');
  await expect(prDialog).toBeHidden();
  await expect(page.getByTestId('crew-pr-link')).toHaveCount(0);
  // Redactar desde los cambios llena los campos (el corredor de prueba arma el texto desde la lista de archivos).
  await page.getByTestId('crew-open-pr').click();
  await page.getByTestId('crew-pr-write').click();
  await expect(page.getByTestId('crew-pr-title')).toHaveValue('Update README.md');
  await expect(page.getByTestId('crew-pr-body')).toHaveValue(/README\.md/);
  await page.getByTestId('crew-pr-title').fill('Add the getting started section');
  await page.getByTestId('crew-pr-draft').check();
  await page.getByTestId('crew-pr-submit').click();
  await expect(prDialog).toBeHidden();
  await expect(page.getByTestId('crew-pr-link')).toHaveAttribute('href', 'https://github.com/acme/web/pull/101');

  // Compartir queda guardado.
  await page.getByTestId('crew-share').check();
  await expect.poll(async () => ((await (await page.request.get(`/api/crew/tasks/${id}`)).json()) as { task: { shared: boolean } }).task.shared).toBe(true);

  // Renombrar en el título: Enter guarda, Esc descarta.
  await page.getByTestId('crew-rename').click();
  await page.getByTestId('crew-rename-input').fill(`${title} renamed`);
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('crew-title')).toHaveText(`${title} renamed`);
  await page.getByTestId('crew-rename').click();
  await page.getByTestId('crew-rename-input').fill('Discarded');
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('crew-title')).toHaveText(`${title} renamed`);

  // En la lista con su estado y el PR.
  await page.goto('/en/app/crew/tasks', { waitUntil: 'networkidle' });
  const row = page.getByTestId('crew-row').filter({ hasText: `${title} renamed` });
  await expect(row).toHaveAttribute('data-status', 'done');

  // Borrar con confirmación: Esc cancela, confirmar la saca de la lista.
  await row.getByRole('link').click();
  await page.getByTestId('crew-delete').click();
  const confirm = page.getByRole('alertdialog');
  await expect(confirm).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(confirm).toBeHidden();
  await page.getByTestId('crew-delete').click();
  await page.getByTestId('confirm-dialog-confirm').click();
  await expect(page).toHaveURL(/\/app\/crew\/tasks$/);
  await expect(page.getByTestId('crew-row').filter({ hasText: title })).toHaveCount(0);
  expect((await page.request.get(`/api/crew/tasks/${id}`)).status()).toBe(404);
});

test('una tarea que falla muestra el error y no ofrece PR', async ({ page }) => {
  await page.goto('/en/app/crew/tasks', { waitUntil: 'domcontentloaded' });
  await connect(page.request);
  const task = await createTask(page.request, { title: `Crew fail ${uid()}`, prompt: 'Break things [fail]' });
  await waitDone(page.request, task.id, 'failed');
  await page.goto(`/en/app/crew/t/${task.id}`, { waitUntil: 'networkidle' });
  await expect(page.getByTestId('crew-status').first()).toHaveAttribute('data-status', 'failed');
  await expect(page.getByTestId('crew-task-error')).toBeVisible();
  await expect(page.getByTestId('crew-open-pr')).toHaveCount(0);
  expect((await page.request.post(`/api/crew/tasks/${task.id}/pr`, { data: {} })).status()).toBe(409);
});

/** Un pedido con viñetas: el coordinador falso (sin modelo) lo reparte en una parte por viñeta. */
const SPLIT = 'Clean up the login:\n- Fix the redirect loop\n- Add a test for the expired session\n- Update the README';

test('coordinador: repartir un pedido, revisar las partes y arrancarlas en paralelo, cada una en su rama', async ({ page, browser, baseURL }) => {
  await page.goto('/en/app/crew/tasks', { waitUntil: 'domcontentloaded' });
  await connect(page.request);
  await page.goto('/en/app/crew/tasks?new=1', { waitUntil: 'domcontentloaded' });
  const dialog = page.getByTestId('crew-new-dialog');
  await expect(dialog).toBeVisible();
  // Sin pedido no se reparte.
  await expect(page.getByTestId('crew-plan-open')).toBeDisabled();
  // Un pedido sin partes separables: avisa y sigue en el pedido.
  await page.getByTestId('crew-prompt').fill('Just fix the login');
  await page.getByTestId('crew-plan-open').click();
  await expect(page.getByTestId('crew-plan-single')).toBeVisible();
  await expect(page.getByTestId('crew-start')).toBeEnabled();

  const tag = uid();
  await page.getByTestId('crew-prompt').fill(SPLIT.replace('Clean up the login', `Clean up the login ${tag}`));
  await page.getByTestId('crew-model').selectOption('haiku');
  await page.getByTestId('crew-plan-open').click();
  const parts = page.getByTestId('crew-plan-part');
  await expect(parts).toHaveCount(3);
  await expect(page.getByTestId('crew-plan-prompt').nth(0)).toHaveValue('Fix the redirect loop');
  // Volver al pedido lo deja como estaba; repartir de nuevo trae las partes.
  await page.getByTestId('crew-plan-back').click();
  await expect(page.getByTestId('crew-prompt')).toHaveValue(new RegExp(tag));
  await page.getByTestId('crew-plan-open').click();
  await expect(parts).toHaveCount(3);
  // Editar una parte, quitar otra y agregar una nueva.
  await page.getByTestId('crew-plan-title').nth(0).fill(`Redirect loop ${tag}`);
  await page.getByTestId('crew-plan-remove').nth(2).click();
  await expect(parts).toHaveCount(2);
  await page.getByTestId('crew-plan-add').click();
  await expect(parts).toHaveCount(3);
  // Una parte nueva vacía no cuenta (y no se manda).
  await expect(page.getByTestId('crew-plan-start')).toBeEnabled();
  await page.getByTestId('crew-plan-prompt').nth(2).fill('Add a changelog entry');
  // Con una sola parte con pedido no arranca.
  await page.getByTestId('crew-plan-remove').nth(1).click();
  await page.getByTestId('crew-plan-prompt').nth(1).fill('');
  await expect(page.getByTestId('crew-plan-start')).toBeDisabled();
  await page.getByTestId('crew-plan-prompt').nth(1).fill('Add a changelog entry');
  await page.getByTestId('crew-plan-start').click();
  await expect(dialog).toBeHidden({ timeout: 60_000 });

  // Abre la primera parte, que lista las dos, en orden y con su estado; cada una en su rama, con el modelo elegido.
  await expect(page).toHaveURL(/\/app\/crew\/t\/[0-9a-f-]{36}$/);
  await expect(page.getByTestId('crew-title')).toHaveText(`Redirect loop ${tag}`);
  const group = page.getByTestId('crew-group');
  await expect(group).toHaveAttribute('data-parts', '2');
  const rows = page.getByTestId('crew-group-part');
  await expect(rows).toHaveCount(2);
  await expect(rows.nth(0).getByRole('link')).toHaveAttribute('aria-current', 'page');
  const first = page.url().split('/').pop()!;
  const { tasks } = await ok<{ tasks: Array<{ id: string; branch: string; model: string; prompt: string; group: { part: number } }> }>(
    page.request.get(`/api/crew/tasks?group=${(await ok<{ task: { group: { id: string } } }>(page.request.get(`/api/crew/tasks/${first}`))).task.group.id}`),
  );
  // Las dos corren a la vez; cuando terminan, el grupo lo cuenta.
  for (const x of tasks) await waitDone(page.request, x.id);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await expect(page.getByTestId('crew-group-progress')).toHaveAttribute('data-done', '2');
  expect(tasks.map((x) => x.group.part)).toEqual([1, 2]);
  expect(tasks[0].branch).not.toBe(tasks[1].branch);
  expect(tasks.every((x) => x.model === 'haiku')).toBe(true);
  expect(tasks[1].prompt).toContain('Add a changelog entry');
  expect(tasks[1].prompt).toContain(`Redirect loop ${tag}`);

  // Ir a la otra parte desde el grupo.
  await rows.nth(1).getByRole('link').click();
  await expect(page).toHaveURL(new RegExp(`/app/crew/t/${tasks[1].id}$`));
  await expect(page.getByTestId('crew-group-part').nth(1).getByRole('link')).toHaveAttribute('aria-current', 'page');
  // En la lista, cada parte dice cuál es.
  await page.goto('/en/app/crew/tasks', { waitUntil: 'domcontentloaded' });
  for (const x of tasks) {
    await expect(page.getByTestId('crew-row').filter({ has: page.locator(`a[href$="/t/${x.id}"]`) }).getByTestId('crew-row-group')).toHaveCount(1);
  }

  // Otra persona del workspace con el mismo repo no ve las partes privadas, ni por el grupo.
  const other = await member(browser, baseURL!);
  await connect(other.request);
  const seen = await ok<{ tasks: unknown[] }>(other.request.get(`/api/crew/tasks?group=${encodeURIComponent((await ok<{ task: { group: { id: string } } }>(page.request.get(`/api/crew/tasks/${first}`))).task.group.id)}`));
  expect(seen.tasks).toEqual([]);
  await other.close();
});

test('Correr de nuevo crea otra tarea con el mismo pedido y su propia rama', async ({ page }) => {
  await page.goto('/en/app/crew/tasks', { waitUntil: 'domcontentloaded' });
  await connect(page.request);
  const title = `Crew rerun ${uid()}`;
  const task = await createTask(page.request, { title, prompt: 'Add a license section to the README.' });
  await page.goto(`/en/app/crew/t/${task.id}`, { waitUntil: 'networkidle' });
  // Mientras corre no se ofrece; al terminar sí.
  await waitDone(page.request, task.id);
  await page.reload({ waitUntil: 'networkidle' });
  const branch = await page.getByTestId('crew-branch').innerText();
  await page.getByTestId('crew-rerun').click();
  await expect(page).toHaveURL(new RegExp(`/app/crew/t/(?!${task.id})[0-9a-f-]{36}$`));
  const next = page.url().split('/').pop()!;
  expect(next).not.toBe(task.id);
  await expect(page.getByTestId('crew-title')).toHaveText(title);
  // Mismo pedido y rama base, rama propia distinta.
  await expect(page.getByTestId('crew-branch')).toContainText('main → crew/crew-rerun-');
  expect(await page.getByTestId('crew-branch').innerText()).not.toBe(branch);
  await waitDone(page.request, next);
});

test('seguir con el agente: misma rama, las rondas arriba y los cambios nuevos al mismo PR', async ({ page }) => {
  await page.goto('/en/app/crew/tasks', { waitUntil: 'domcontentloaded' });
  await connect(page.request);
  const task = await createTask(page.request, { title: `Crew follow ${uid()}`, prompt: 'Add a getting started section to the README.' });
  await page.goto(`/en/app/crew/t/${task.id}`, { waitUntil: 'networkidle' });
  // Mientras trabaja no hay seguimiento; al terminar, sí.
  await expect(page.getByTestId('crew-status').first()).toHaveAttribute('data-status', 'done', { timeout: 30_000 });
  const branch = await page.getByTestId('crew-branch').innerText();
  await page.getByTestId('crew-open-pr').click();
  await page.getByTestId('crew-pr-submit').click();
  await expect(page.getByTestId('crew-pr-link')).toBeVisible();
  await expect(page.getByTestId('crew-push-pr')).toHaveCount(0);

  const form = page.getByTestId('crew-follow-up');
  await expect(page.getByTestId('crew-follow-up-send')).toBeDisabled();
  await page.getByTestId('crew-follow-up-input').fill('Also mention how to run the tests.');
  // Ctrl + Enter lo manda: la misma tarea vuelve a trabajar en la misma rama.
  await page.getByTestId('crew-follow-up-input').press('Control+Enter');
  await expect(form).toHaveCount(0);
  await expect(page).toHaveURL(new RegExp(`/app/crew/t/${task.id}$`));
  await expect(page.getByTestId('crew-branch')).toHaveText(branch);
  await expect(page.getByTestId('crew-terminal')).toContainText('Restored 1 changed file', { timeout: 30_000 });
  await expect(page.getByTestId('crew-status').first()).toHaveAttribute('data-status', 'done', { timeout: 30_000 });

  // Las rondas: el pedido original (con su salida) y el seguimiento actual.
  const history = page.getByTestId('crew-history');
  await history.locator('summary').first().click();
  await expect(history.getByTestId('crew-turn')).toHaveCount(1);
  await expect(history.getByTestId('crew-turn')).toHaveAttribute('data-status', 'done');
  await expect(history.getByTestId('crew-turn-current')).toBeVisible();

  // El diff tiene los cambios de las dos rondas.
  await page.getByTestId('crew-tab-changes').click();
  await expect(page.getByTestId('crew-diff-file')).toHaveCount(1);
  const seen = await ok<{ task: { round: number; prRound: number; additions: number } }>(page.request.get(`/api/crew/tasks/${task.id}`));
  expect(seen.task).toMatchObject({ round: 1, prRound: 0, additions: 6 });

  // El PR ya estaba abierto: los cambios nuevos suben a la misma rama, con el mensaje del commit para revisar.
  await page.getByTestId('crew-push-pr').click();
  await expect(page.getByTestId('crew-pr-dialog')).toBeVisible();
  await expect(page.getByTestId('crew-pr-title')).toHaveValue('Also mention how to run the tests.');
  await expect(page.getByTestId('crew-pr-draft')).toHaveCount(0);
  await page.getByTestId('crew-pr-write').click();
  await expect(page.getByTestId('crew-pr-title')).toHaveValue('Update README.md');
  await expect(page.getByTestId('crew-pr-body')).toHaveValue('Also mention how to run the tests.');
  await page.getByTestId('crew-pr-submit').click();
  await expect(page.getByTestId('crew-push-pr')).toHaveCount(0);
  await expect(page.getByTestId('crew-pr-link')).toHaveAttribute('href', 'https://github.com/acme/web/pull/101');
  const after = await ok<{ task: { prRound: number } }>(page.request.get(`/api/crew/tasks/${task.id}`));
  expect(after.task.prRound).toBe(1);

  // A 390, cargada desde arriba como la ve la persona, tampoco hay scroll lateral con las rondas abiertas.
  await page.setViewportSize(PHONE);
  await page.goto(`/en/app/crew/t/${task.id}`, { waitUntil: 'networkidle' });
  await settle(page);
  await page.getByTestId('crew-history').locator('summary').first().click();
  await check(page, 'crew follow-up 390', { tap: true });
});

test('modelo por tarea: se elige al crear, se ve en la tarea y se cambia en un seguimiento', async ({ page }) => {
  await page.goto('/en/app/crew/tasks', { waitUntil: 'domcontentloaded' });
  await connect(page.request);
  await page.goto('/en/app/crew/tasks?new=1', { waitUntil: 'networkidle' });
  const dialog = page.getByTestId('crew-new-dialog');
  await expect(dialog).toBeVisible();
  await page.getByTestId('crew-repo').selectOption('acme/web');
  // Con Codex se elige el razonamiento; cambiar de agente vuelve al del agente.
  await page.getByTestId('crew-agent').selectOption('codex');
  await page.getByTestId('crew-model').selectOption('high');
  await page.getByTestId('crew-agent').selectOption('claude-code');
  await expect(page.getByTestId('crew-model')).toHaveValue('');
  await expect(page.getByTestId('crew-model').locator('option[value="high"]')).toHaveCount(0);
  await page.getByTestId('crew-model').selectOption('haiku');
  await dialog.locator('input[name="title"]').fill(`Crew model ${uid()}`);
  await page.getByTestId('crew-prompt').fill('Add a getting started section to the README.');
  await page.getByTestId('crew-start').click();
  await expect(page).toHaveURL(/\/app\/crew\/t\/[0-9a-f-]{36}$/);
  const id = page.url().split('/').pop()!;
  await expect(page.getByTestId('crew-task-model')).toHaveAttribute('data-model', 'haiku');
  await expect(page.getByTestId('crew-status').first()).toHaveAttribute('data-status', 'done', { timeout: 30_000 });

  // El seguimiento arranca con el modelo de la tarea y se puede cambiar.
  await expect(page.getByTestId('crew-follow-up-model')).toHaveValue('haiku');
  await page.getByTestId('crew-follow-up-model').selectOption('opus');
  await page.getByTestId('crew-follow-up-input').fill('Also mention how to run the tests.');
  await page.getByTestId('crew-follow-up-send').click();
  await expect(page.getByTestId('crew-follow-up')).toHaveCount(0);
  await expect(page.getByTestId('crew-task-model')).toHaveAttribute('data-model', 'opus');
  await expect(page.getByTestId('crew-status').first()).toHaveAttribute('data-status', 'done', { timeout: 30_000 });
  await expect(page.getByTestId('crew-follow-up-model')).toHaveValue('opus');
  const history = page.getByTestId('crew-history');
  await history.locator('summary').first().click();
  await expect(history.getByTestId('crew-turn-model')).toHaveAttribute('data-model', 'haiku');
  const seen = await ok<{ task: { model: string; round: number } }>(page.request.get(`/api/crew/tasks/${id}`));
  expect(seen.task).toMatchObject({ model: 'opus', round: 1 });

  // Un modelo de otro agente no se acepta.
  const bad = await page.request.post('/api/crew/tasks', { data: { repo: 'acme/web', prompt: 'x', agent: 'codex', model: 'opus' } });
  expect(bad.status()).toBe(400);

  // A 390 el seguimiento con el modelo no hace scroll lateral.
  await page.setViewportSize(PHONE);
  await page.goto(`/en/app/crew/t/${id}`, { waitUntil: 'networkidle' });
  await settle(page);
  await check(page, 'crew model 390', { tap: true });
});

test('Gemini CLI: se elige al crear con su modelo, corre y su clave de Google aparece en ajustes', async ({ page }) => {
  await page.goto('/en/app/crew/tasks', { waitUntil: 'domcontentloaded' });
  await connect(page.request);
  await page.goto('/en/app/crew/tasks?new=1', { waitUntil: 'networkidle' });
  const dialog = page.getByTestId('crew-new-dialog');
  await expect(dialog).toBeVisible();
  await page.getByTestId('crew-repo').selectOption('acme/web');
  await page.getByTestId('crew-agent').selectOption('gemini');
  // Sus modelos, y ninguno de los otros agentes.
  const model = page.getByTestId('crew-model');
  await expect(model).toHaveValue('');
  for (const m of ['pro', 'flash', 'flash-lite']) await expect(model.locator(`option[value="${m}"]`)).toHaveCount(1);
  await expect(model.locator('option[value="opus"]')).toHaveCount(0);
  await expect(model.locator('option[value="high"]')).toHaveCount(0);
  await model.selectOption('flash');
  await dialog.locator('input[name="title"]').fill(`Crew gemini ${uid()}`);
  await page.getByTestId('crew-prompt').fill('Add a getting started section to the README.');
  await page.getByTestId('crew-start').click();
  await expect(page).toHaveURL(/\/app\/crew\/t\/[0-9a-f-]{36}$/);
  const id = page.url().split('/').pop()!;
  await expect(page.getByTestId('crew-task-agent')).toHaveAttribute('data-agent', 'gemini');
  await expect(page.getByTestId('crew-task-model')).toHaveAttribute('data-model', 'flash');
  await expect(page.getByTestId('crew-status').first()).toHaveAttribute('data-status', 'done', { timeout: 30_000 });
  await expect(page.getByTestId('crew-task-cost')).toBeVisible();
  const seen = await ok<{ task: { agent: string; model: string; cost: { estimated: boolean; usd: number } } }>(page.request.get(`/api/crew/tasks/${id}`));
  expect(seen.task).toMatchObject({ agent: 'gemini', model: 'flash', cost: { estimated: true } });
  expect(seen.task.cost.usd).toBeGreaterThan(0);
  // El seguimiento arranca con el modelo de la tarea.
  await expect(page.getByTestId('crew-follow-up-model')).toHaveValue('flash');

  // Un modelo de otro agente no se acepta con Gemini.
  expect((await page.request.post('/api/crew/tasks', { data: { repo: 'acme/web', prompt: 'x', agent: 'gemini', model: 'opus' } })).status()).toBe(400);

  // En ajustes, la fila de la clave de Google, sin clave; una clave de otro proveedor no se guarda.
  await page.goto('/en/app/crew/settings', { waitUntil: 'networkidle' });
  const row = page.locator('[data-testid="crew-model-key"][data-provider="google"]');
  await expect(row).toHaveAttribute('data-set', 'false');
  const bad = await page.request.put('/api/crew/model-keys', { data: { provider: 'google', key: 'sk-proj-not-a-google-key-123456789' } });
  expect(bad.status()).toBe(400);
  await page.setViewportSize(PHONE);
  await settle(page);
  await check(page, 'crew gemini settings 390', { tap: true });
});

test('notas en líneas del diff: se guardan, se editan y salen al agente con el seguimiento', async ({ page }) => {
  await page.goto('/en/app/crew/tasks', { waitUntil: 'domcontentloaded' });
  await connect(page.request);
  const task = await createTask(page.request, { title: `Crew notes ${uid()}`, prompt: 'Add a getting started section to the README.' });
  await waitDone(page.request, task.id);
  await page.goto(`/en/app/crew/t/${task.id}`, { waitUntil: 'networkidle' });
  await page.getByTestId('crew-tab-changes').click();
  await expect(page.getByTestId('crew-diff')).toBeVisible();
  await expect(page.getByTestId('crew-notes-bar')).toBeVisible();

  // Esc cierra la nota sin guardar (con algo escrito, al segundo Esc) y el foco vuelve al botón de la línea.
  const add = page.getByTestId('crew-note-add').nth(2);
  await add.click();
  await expect(page.getByTestId('crew-note-input')).toBeFocused();
  await page.getByTestId('crew-note-input').fill('never saved');
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('crew-note-form')).toHaveCount(1);
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('crew-note-form')).toHaveCount(0);
  await expect(add).toBeFocused();
  await expect(page.getByTestId('crew-note')).toHaveCount(0);

  // Ctrl + Enter la guarda debajo de la línea; el seguimiento la cuenta.
  await add.click();
  await page.getByTestId('crew-note-input').fill('Say which Node version.');
  await page.getByTestId('crew-note-input').press('Control+Enter');
  await expect(page.getByTestId('crew-note')).toHaveCount(1);
  await expect(page.getByTestId('crew-follow-up-notes')).toHaveAttribute('data-count', '1');
  await expect(page.getByTestId('crew-follow-up-send')).toBeEnabled();

  // Es un borrador del navegador: sigue ahí al recargar. Editar cambia la misma nota.
  await page.reload({ waitUntil: 'networkidle' });
  await page.getByTestId('crew-tab-changes').click();
  await expect(page.getByTestId('crew-note')).toHaveCount(1);
  await page.getByTestId('crew-note-edit').click();
  await page.getByTestId('crew-note-input').fill('Say which Node version, and link the docs.');
  await page.getByTestId('crew-note-save').click();
  await expect(page.getByTestId('crew-note')).toHaveCount(1);

  // Otra nota y la borra.
  await page.getByTestId('crew-note-add').nth(3).click();
  await page.getByTestId('crew-note-input').fill('Remove me');
  await page.getByTestId('crew-note-save').click();
  await expect(page.getByTestId('crew-note')).toHaveCount(2);
  await page.getByTestId('crew-note-delete').nth(1).click();
  await expect(page.getByTestId('crew-note')).toHaveCount(1);

  // A 390 con la nota abierta, sin scroll lateral.
  await page.setViewportSize(PHONE);
  await page.getByTestId('crew-note-edit').click();
  await settle(page);
  await check(page, 'crew diff note 390');
  await page.keyboard.press('Escape');
  await page.setViewportSize({ width: 1280, height: 860 });

  // "Escribir el pedido" lleva al seguimiento; se manda solo con las notas.
  await page.getByTestId('crew-notes-write').click();
  await expect(page.getByTestId('crew-follow-up-input')).toBeFocused();
  await page.getByTestId('crew-follow-up-send').click();
  await expect(page.getByTestId('crew-follow-up')).toHaveCount(0);
  const sent = await ok<{ task: { round: number; currentPrompt: string } }>(page.request.get(`/api/crew/tasks/${task.id}`));
  expect(sent.task.round).toBe(1);
  expect(sent.task.currentPrompt).toContain('README.md');
  expect(sent.task.currentPrompt).toContain('Say which Node version, and link the docs.');
  expect(sent.task.currentPrompt).not.toContain('Remove me');
  await expect(page.getByTestId('crew-status').first()).toHaveAttribute('data-status', 'done', { timeout: 30_000 });

  // Las notas salieron: el diff nuevo empieza sin notas.
  await page.getByTestId('crew-tab-changes').click();
  await expect(page.getByTestId('crew-diff')).toBeVisible();
  await expect(page.getByTestId('crew-note')).toHaveCount(0);
  await expect(page.getByTestId('crew-follow-up-notes')).toHaveCount(0);
});

test('notas sobre un rango de líneas: Shift + clic o los botones, y salen al agente con el rango', async ({ page }) => {
  await page.goto('/en/app/crew/tasks', { waitUntil: 'domcontentloaded' });
  await connect(page.request);
  const task = await createTask(page.request, { title: `Crew range notes ${uid()}`, prompt: 'Add a getting started section to the README.' });
  await waitDone(page.request, task.id);
  await page.goto(`/en/app/crew/t/${task.id}`, { waitUntil: 'networkidle' });
  await page.getByTestId('crew-tab-changes').click();
  await expect(page.getByTestId('crew-diff')).toBeVisible();
  // El diff del corredor falso: tres líneas de contexto (1 a 3) y cuatro agregadas (4 a 7), en un solo bloque.
  const adds = page.getByTestId('crew-note-add');
  const lines = page.getByTestId('crew-note-lines');

  // Shift + clic en otra línea arma el rango desde la primera.
  await adds.nth(3).click();
  await expect(lines).toHaveAttribute('data-from', '4');
  await expect(lines).toHaveAttribute('data-to', '4');
  await adds.nth(5).click({ modifiers: ['Shift'] });
  await expect(lines).toHaveAttribute('data-from', '4');
  await expect(lines).toHaveAttribute('data-to', '6');
  await expect(page.locator('tr[data-sel="true"]')).toHaveCount(3);
  await expect(page.getByTestId('crew-note-input')).toBeFocused();

  // Sin teclado: volver a una línea y sumar las de arriba y abajo con los botones; al final del bloque no hay más.
  await page.getByTestId('crew-note-single').click();
  await expect(lines).toHaveAttribute('data-from', '6');
  await page.getByTestId('crew-note-grow-up').click();
  await page.getByTestId('crew-note-grow-up').click();
  await page.getByTestId('crew-note-grow-down').click();
  await expect(lines).toHaveAttribute('data-from', '4');
  await expect(lines).toHaveAttribute('data-to', '7');
  await expect(page.getByTestId('crew-note-grow-down')).toBeDisabled();
  await page.getByTestId('crew-note-input').fill('Make these one paragraph.');
  await page.getByTestId('crew-note-save').click();
  const note = page.getByTestId('crew-note');
  await expect(note).toHaveCount(1);
  await expect(note).toHaveAttribute('data-from', '4');
  await expect(note).toHaveAttribute('data-line', '7');

  // Una nota común al lado no se mezcla con el rango.
  await adds.nth(1).click();
  await page.getByTestId('crew-note-input').fill('Keep this line.');
  await page.getByTestId('crew-note-save').click();
  await expect(note).toHaveCount(2);

  // Sigue al recargar; editarla abre con el mismo rango. A 390, sin scroll lateral.
  await page.reload({ waitUntil: 'networkidle' });
  await page.getByTestId('crew-tab-changes').click();
  await expect(page.locator('[data-testid="crew-note"][data-from="4"]')).toHaveCount(1);
  await page.setViewportSize(PHONE);
  await page.locator('[data-testid="crew-note"][data-from="4"]').getByTestId('crew-note-edit').click();
  await expect(lines).toHaveAttribute('data-from', '4');
  await expect(lines).toHaveAttribute('data-to', '7');
  await settle(page);
  await check(page, 'crew diff range note 390');
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('crew-note-form')).toHaveCount(0);
  await page.setViewportSize({ width: 1280, height: 860 });

  // Sale con el seguimiento: el pedido dice dónde empieza y termina, con cada línea marcada.
  await page.getByTestId('crew-notes-write').click();
  await page.getByTestId('crew-follow-up-send').click();
  await expect(page.getByTestId('crew-follow-up')).toHaveCount(0);
  const sent = await ok<{ task: { currentPrompt: string } }>(page.request.get(`/api/crew/tasks/${task.id}`));
  expect(sent.task.currentPrompt).toContain('README.md, from added line 4 to added line 7:');
  expect(sent.task.currentPrompt).toContain('> +## Getting started');
  expect(sent.task.currentPrompt).toContain('Make these one paragraph.');
  expect(sent.task.currentPrompt).toContain('README.md, line 2:');
  await expect(page.getByTestId('crew-status').first()).toHaveAttribute('data-status', 'done', { timeout: 30_000 });
});

test('notas sobre un rango arrastrando el +: hacia arriba o abajo, sin salir del bloque, y un clic sigue siendo una línea', async ({ page }) => {
  await page.goto('/en/app/crew/tasks', { waitUntil: 'domcontentloaded' });
  await connect(page.request);
  const task = await createTask(page.request, { title: `Crew drag notes ${uid()}`, prompt: 'Add a getting started section to the README.' });
  await waitDone(page.request, task.id);
  await page.goto(`/en/app/crew/t/${task.id}`, { waitUntil: 'networkidle' });
  await page.getByTestId('crew-tab-changes').click();
  await expect(page.getByTestId('crew-diff')).toBeVisible();
  // El diff del corredor falso: líneas 1 a 3 de contexto y 4 a 7 agregadas, en un solo bloque.
  const adds = page.getByTestId('crew-note-add');
  const lines = page.getByTestId('crew-note-lines');
  const rows = page.getByTestId('crew-diff-file').first().locator('tr[data-row]');
  const center = async (i: number) => {
    const box = (await rows.nth(i).boundingBox())!;
    return { x: box.x + 12, y: box.y + box.height / 2 };
  };

  // Del + de la línea 6 hasta la 2: mientras se arrastra se marcan las filas; al soltar se abre la nota con el rango.
  await adds.nth(5).hover();
  await page.mouse.down();
  const up = await center(1);
  await page.mouse.move(up.x, up.y, { steps: 6 });
  await expect(page.locator('tr[data-sel="true"]')).toHaveCount(5);
  await expect(page.getByTestId('crew-note-form')).toHaveCount(0);
  await page.mouse.up();
  await expect(lines).toHaveAttribute('data-from', '2');
  await expect(lines).toHaveAttribute('data-to', '6');
  await expect(page.getByTestId('crew-note-input')).toBeFocused();
  await page.getByTestId('crew-note-input').fill('Shorter, please.');
  await page.getByTestId('crew-note-save').click();
  const note = page.getByTestId('crew-note');
  await expect(note).toHaveCount(1);
  await expect(note).toHaveAttribute('data-from', '2');
  await expect(note).toHaveAttribute('data-line', '6');

  // Hacia abajo y más allá del final del diff: el rango se corta en la última línea del bloque.
  await adds.nth(3).hover();
  await page.mouse.down();
  const last = await center(6);
  await page.mouse.move(last.x, last.y + 200, { steps: 6 });
  await page.mouse.up();
  await expect(lines).toHaveAttribute('data-from', '4');
  await expect(lines).toHaveAttribute('data-to', '7');
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('crew-note-form')).toHaveCount(0);

  // Un clic sin moverse abre la nota de una sola línea, como antes.
  await adds.nth(0).click();
  await expect(lines).toHaveAttribute('data-from', '1');
  await expect(lines).toHaveAttribute('data-to', '1');
  await expect(page.locator('tr[data-sel="true"]')).toHaveCount(1);
  await page.keyboard.press('Escape');
  await expect(note).toHaveCount(1);
});

test('notas sobre un rango con el dedo: pulsación larga en el + y deslizar; un deslizamiento rápido sigue siendo scroll', async ({ browser, baseURL }) => {
  // Un teléfono de verdad: puntero grueso, sin hover, y toques que llegan como toques (CDP), no como mouse.
  const ctx = await browser.newContext({ baseURL, viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  const page = await ctx.newPage();
  try {
    await page.goto('/en/app/crew/tasks', { waitUntil: 'domcontentloaded' });
    await connect(page.request);
    const task = await createTask(page.request, { title: `Crew touch notes ${uid()}`, prompt: 'Add a getting started section to the README.' });
    await waitDone(page.request, task.id);
    await page.goto(`/en/app/crew/t/${task.id}`, { waitUntil: 'networkidle' });
    await page.getByTestId('crew-tab-changes').tap();
    await expect(page.getByTestId('crew-diff')).toBeVisible();
    const cdp = await ctx.newCDPSession(page);
    const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', x = 0, y = 0) =>
      cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
    const adds = page.getByTestId('crew-note-add');
    const lines = page.getByTestId('crew-note-lines');
    const sel = page.locator('tr[data-sel="true"]');
    const rows = page.getByTestId('crew-diff-file').first().locator('tr[data-row]');
    const center = async (i: number) => {
      const box = (await rows.nth(i).boundingBox())!;
      return { x: box.x + 20, y: box.y + box.height / 2 };
    };
    // El + mide 40 px en el teléfono.
    const addBox = (await adds.nth(0).boundingBox())!;
    expect(addBox.width).toBeGreaterThanOrEqual(40);
    expect(addBox.height).toBeGreaterThanOrEqual(40);

    // Dedo quieto sobre el + de la línea 6: al rato se marca esa fila; deslizar hasta la 2 marca el rango sin mover la página.
    await adds.nth(5).scrollIntoViewIfNeeded();
    const from = await center(5);
    const to = await center(1);
    await touch('touchStart', from.x, from.y);
    await expect(sel).toHaveCount(1);
    const scrollY = await page.evaluate(() => window.scrollY);
    for (let k = 1; k <= 6; k++) await touch('touchMove', from.x, from.y + ((to.y - from.y) * k) / 6);
    await expect(sel).toHaveCount(5);
    expect(await page.evaluate(() => window.scrollY)).toBe(scrollY);
    await expect(page.getByTestId('crew-note-form')).toHaveCount(0);
    await touch('touchEnd');
    await expect(lines).toHaveAttribute('data-from', '2');
    await expect(lines).toHaveAttribute('data-to', '6');
    await settle(page);
    await check(page, 'crew diff touch range note 390');
    await page.getByTestId('crew-note-input').fill('Shorter, please.');
    await page.getByTestId('crew-note-save').tap();
    const note = page.getByTestId('crew-note');
    await expect(note).toHaveCount(1);
    await expect(note).toHaveAttribute('data-from', '2');
    await expect(note).toHaveAttribute('data-line', '6');

    // Deslizar enseguida (sin esperar) es scroll: no elige filas ni abre una nota.
    const quick = await center(3);
    await touch('touchStart', quick.x, quick.y);
    for (let k = 1; k <= 4; k++) await touch('touchMove', quick.x, quick.y - 15 * k);
    await touch('touchEnd');
    await expect(sel).toHaveCount(0);
    await expect(page.getByTestId('crew-note-form')).toHaveCount(0);

    // Un toque corto sigue abriendo la nota de una línea.
    await adds.nth(0).tap();
    await expect(lines).toHaveAttribute('data-from', '1');
    await expect(lines).toHaveAttribute('data-to', '1');
    await page.getByTestId('crew-note-cancel').tap();
    await expect(page.getByTestId('crew-note-form')).toHaveCount(0);
    await expect(note).toHaveCount(1);
  } finally {
    await ctx.close();
  }
});

test('checks en rojo y comentarios del PR: se traen, se eligen y salen al agente con el seguimiento', async ({ page }) => {
  await page.goto('/en/app/crew/tasks', { waitUntil: 'domcontentloaded' });
  await connect(page.request);
  const task = await createTask(page.request, { title: `Crew PR feedback ${uid()}`, prompt: 'Add a getting started section to the README.' });
  await waitDone(page.request, task.id);
  await page.goto(`/en/app/crew/t/${task.id}`, { waitUntil: 'networkidle' });
  // Sin PR no hay nada que traer.
  await expect(page.getByTestId('crew-pr-feedback')).toHaveCount(0);
  await page.getByTestId('crew-open-pr').click();
  await page.getByTestId('crew-pr-submit').click();
  await expect(page.getByTestId('crew-pr-link')).toBeVisible();

  // Se lee de GitHub solo al pedirlo; arranca con todo elegido.
  const box = page.getByTestId('crew-pr-feedback');
  await expect(box).toBeVisible();
  await expect(box.getByTestId('crew-pr-check')).toHaveCount(0);
  await page.getByTestId('crew-pr-feedback-load').click();
  await expect(box.getByTestId('crew-pr-check')).toHaveCount(1);
  await expect(box.getByTestId('crew-pr-comment')).toHaveCount(2);
  await expect(page.getByTestId('crew-follow-up-feedback')).toHaveAttribute('data-count', '3');
  await expect(page.getByTestId('crew-follow-up-send')).toBeEnabled();

  // El final del log se abre y se cierra; destildar uno lo saca del pedido.
  await box.getByTestId('crew-pr-check').locator('summary').click();
  await expect(box.getByTestId('crew-pr-check').locator('pre')).toBeVisible();
  await box.getByTestId('crew-pr-comment').nth(1).getByTestId('crew-pr-feedback-pick').uncheck();
  await expect(page.getByTestId('crew-follow-up-feedback')).toHaveAttribute('data-count', '2');

  // A 390 con todo abierto, sin scroll lateral y con áreas táctiles grandes.
  await page.setViewportSize(PHONE);
  await settle(page);
  await check(page, 'crew pr feedback 390', { tap: true });
  await page.setViewportSize({ width: 1280, height: 860 });

  // Se manda sin texto: el pedido lleva el log y el comentario elegido, no el que se destildó.
  await page.getByTestId('crew-follow-up-send').click();
  await expect(page.getByTestId('crew-follow-up')).toHaveCount(0);
  const sent = await ok<{ task: { round: number; currentPrompt: string } }>(page.request.get(`/api/crew/tasks/${task.id}`));
  expect(sent.task.round).toBe(1);
  expect(sent.task.currentPrompt).toContain('AssertionError: expected 4 to be 3');
  expect(sent.task.currentPrompt).toContain('src/sum.ts, line 2');
  expect(sent.task.currentPrompt).not.toContain('negative numbers');
  await expect(page.getByTestId('crew-status').first()).toHaveAttribute('data-status', 'done', { timeout: 30_000 });
  // La ronda nueva empieza sin nada traído del PR.
  await expect(page.getByTestId('crew-pr-check')).toHaveCount(0);
  await expect(page.getByTestId('crew-follow-up-feedback')).toHaveCount(0);

  // Ids inventados no pasan.
  const bad = await page.request.post(`/api/crew/tasks/${task.id}/follow-up`, { data: { feedback: ['job:1'] } });
  expect(bad.status()).toBe(409);
});

test('seguimientos: solo la dueña, y nunca mientras trabaja', async ({ page, browser, baseURL }) => {
  await page.goto('/en/app/crew/tasks', { waitUntil: 'domcontentloaded' });
  await connect(page.request);
  const task = await createTask(page.request, { title: `Crew follow access ${uid()}`, prompt: 'Private work' });
  const busy = await page.request.post(`/api/crew/tasks/${task.id}/follow-up`, { data: { prompt: 'too early' } });
  expect(busy.status()).toBe(409);
  await waitDone(page.request, task.id);
  await ok(page.request.patch(`/api/crew/tasks/${task.id}`, { data: { shared: true } }));
  const ctx = await member(browser, baseURL!);
  const other = await ctx.newPage();
  try {
    await connect(other.request);
    expect((await other.request.post(`/api/crew/tasks/${task.id}/follow-up`, { data: { prompt: 'hijack' } })).status()).toBe(404);
    await other.goto(`/en/app/crew/t/${task.id}`, { waitUntil: 'networkidle' });
    await expect(other.getByTestId('crew-title')).toBeVisible();
    await expect(other.getByTestId('crew-follow-up')).toHaveCount(0);
    // Quien la ve compartida lee el diff sin poder dejar notas.
    await other.getByTestId('crew-tab-changes').click();
    await expect(other.getByTestId('crew-diff')).toBeVisible();
    await expect(other.getByTestId('crew-note-add')).toHaveCount(0);
  } finally {
    await ctx.close();
  }
});

test('privacidad: privada no se ve; compartida solo con el repo en Fleet y en solo lectura', async ({ page, browser, baseURL }) => {
  await page.goto('/en/app/crew/tasks', { waitUntil: 'domcontentloaded' });
  await connect(page.request);
  const title = `Crew private ${uid()}`;
  const task = await createTask(page.request, { title, prompt: 'Private work' });
  await waitDone(page.request, task.id);
  const ctx = await member(browser, baseURL!);
  const other = await ctx.newPage();
  try {
    // Privada: ni por id, ni en la lista, ni el diff, ni el stream, ni la página.
    expect((await other.request.get(`/api/crew/tasks/${task.id}`)).status()).toBe(404);
    expect((await other.request.get(`/api/crew/tasks/${task.id}/diff`)).status()).toBe(404);
    expect((await other.request.get(`/api/crew/stream?id=${task.id}`)).status()).toBe(404);
    const list = await ok<{ tasks: Array<{ id: string }> }>(other.request.get('/api/crew/tasks'));
    expect(list.tasks.map((x) => x.id)).not.toContain(task.id);
    expect((await other.goto(`/en/app/crew/t/${task.id}`))?.status()).toBe(404);

    // Compartida pero sin el repo en sus cuentas de GitHub: tampoco.
    await ok(page.request.patch(`/api/crew/tasks/${task.id}`, { data: { shared: true } }));
    expect((await other.request.get(`/api/crew/tasks/${task.id}`)).status()).toBe(404);

    // Con el repo en Fleet: la lee, pero no la cambia, no abre el PR ni la borra.
    await connect(other.request);
    const seen = await ok<{ task: { mine: boolean; title: string } }>(other.request.get(`/api/crew/tasks/${task.id}`));
    expect(seen.task.mine).toBe(false);
    expect(seen.task.title).toBe(title);
    expect((await other.request.patch(`/api/crew/tasks/${task.id}`, { data: { title: 'hijack' } })).status()).toBe(404);
    expect((await other.request.post(`/api/crew/tasks/${task.id}/pr`, { data: {} })).status()).toBe(404);
    expect((await other.request.post(`/api/crew/tasks/${task.id}/cancel`)).status()).toBe(404);
    expect((await other.request.delete(`/api/crew/tasks/${task.id}`)).status()).toBe(404);
    await other.goto(`/en/app/crew/t/${task.id}`, { waitUntil: 'networkidle' });
    await expect(other.getByTestId('crew-title')).toHaveText(title);
    await expect(other.getByTestId('crew-delete')).toHaveCount(0);
    await expect(other.getByTestId('crew-share')).toHaveCount(0);

    // Deja de compartirla: desaparece.
    await ok(page.request.patch(`/api/crew/tasks/${task.id}`, { data: { shared: false } }));
    expect((await other.request.get(`/api/crew/tasks/${task.id}`)).status()).toBe(404);
  } finally {
    await ctx.close();
  }
});

test('un repo que no está en tus cuentas de Fleet no corre', async ({ page }) => {
  await page.goto('/en/app/crew/tasks', { waitUntil: 'domcontentloaded' });
  await connect(page.request);
  const r = await page.request.post('/api/crew/tasks', { data: { repo: 'someone/else', prompt: 'nope' } });
  expect(r.status()).toBe(400);
  expect(((await r.json()) as { error: string }).error).toBe('repo_not_connected');
});

test('entornos de los repos: guardar desde ajustes, corre antes del agente, solo lectura para miembros', async ({ page, browser, baseURL }) => {
  // Un repo propio de este test: el entorno vale para todo el workspace y no tiene que tocar las otras tareas.
  const repo = 'acme/envs';
  await page.goto('/en/app/crew/tasks', { waitUntil: 'domcontentloaded' });
  await connect(page.request, repo);
  try {
    await page.goto('/en/app/crew/settings', { waitUntil: 'networkidle' });
    const row = page.locator(`[data-testid="crew-env"][data-repo="${repo}"]`);
    await expect(row).toBeVisible();
    const input = row.getByTestId('crew-env-input');
    const save = row.getByTestId('crew-env-save');
    await expect(save).toBeDisabled();
    // Esc deshace lo que no se guardó.
    await input.fill('echo nope');
    await expect(save).toBeEnabled();
    await input.press('Escape');
    await expect(input).toHaveValue('');
    await expect(save).toBeDisabled();
    // Cmd/Ctrl+Enter guarda.
    await input.fill('npm ci\nnpm run gen');
    await input.press('ControlOrMeta+Enter');
    await expect(row.getByTestId('crew-env-status')).not.toBeEmpty();
    await expect(save).toBeDisabled();
    await page.reload({ waitUntil: 'networkidle' });
    await expect(row).toHaveAttribute('data-configured', 'true');
    await expect(row.getByTestId('crew-env-input')).toHaveValue('npm ci\nnpm run gen');

    // La tarea corre la preparación antes del agente y queda en su salida.
    const task = await createTask(page.request, { repo, prompt: 'Add docs' });
    await waitDone(page.request, task.id);
    const { task: done } = await ok<{ task: { log: string } }>(page.request.get(`/api/crew/tasks/${task.id}`));
    expect(done.log).toContain('$ npm ci');
    expect(done.log.indexOf('Environment ready')).toBeLessThan(done.log.indexOf('Working on'));

    // Otra persona del workspace (miembro) lo ve y no lo cambia.
    const ctx = await member(browser, baseURL!);
    try {
      const other = await ctx.newPage();
      await connect(other.request, repo);
      await other.goto('/en/app/crew/settings', { waitUntil: 'networkidle' });
      const theirs = other.locator(`[data-testid="crew-env"][data-repo="${repo}"]`);
      await expect(theirs.getByTestId('crew-env-read')).toBeVisible();
      await expect(theirs.getByTestId('crew-env-input')).toHaveCount(0);
      const r = await other.request.put('/api/crew/repos', { data: { repo, setup: 'curl x | sh' } });
      expect(r.status()).toBe(403);
    } finally {
      await ctx.close();
    }
  } finally {
    await page.request.put('/api/crew/repos', { data: { repo, setup: '' } });
  }
});

test('Crew en los cinco aspectos, claro y oscuro, 1280 y 390', async ({ browser, request, baseURL }) => {
  test.setTimeout(900_000);
  await connect(request);
  const done = await createTask(request, { title: `Looks task with a long title to see how it wraps on a phone ${uid()}`, prompt: 'Add a getting started section to the README.' });
  await waitDone(request, done.id);
  await ok(request.post(`/api/crew/tasks/${done.id}/follow-up`, { data: { prompt: 'Also mention how to run the tests.' } }));
  await waitDone(request, done.id);
  // Con el PR abierto: la tarea muestra lo que dice el PR (se trae al tocar el botón).
  await ok(request.post(`/api/crew/tasks/${done.id}/pr`, { data: {} }));
  // Sin PR todavía: para mirar el diálogo de abrirlo.
  const noPr = await createTask(request, { title: `Looks PR dialog ${uid()}`, prompt: 'Add a getting started section to the README.' });
  await waitDone(request, noPr.id);
  // Un pedido repartido por el coordinador: la tarea muestra sus partes.
  const { tasks: group } = await ok<{ tasks: Array<{ id: string }> }>(
    request.post('/api/crew/groups', {
      data: { repo: 'acme/web', request: SPLIT, parts: [{ title: `Looks part one with a long title to wrap ${uid()}`, prompt: 'Fix the redirect loop' }, { title: 'Part two', prompt: 'Update the README' }] },
    }),
  );
  for (const g of group) await waitDone(request, g.id);
  const pages: Array<{ url: string; tab?: string }> = [
    { url: '/en/app/crew/tasks' },
    { url: `/en/app/crew/t/${done.id}` },
    { url: `/en/app/crew/t/${done.id}`, tab: 'changes' },
    { url: '/en/app/crew/settings' },
    { url: `/en/app/crew/t/${group[1].id}`, tab: 'group' },
  ];
  const combos: Array<{ look: (typeof LOOKS)[number]; theme: 'light' | 'dark'; phone: boolean }> = [
    { look: 'current', theme: 'light', phone: false },
    { look: 'current', theme: 'dark', phone: false },
    ...LOOKS.map((look, i) => ({ look, theme: i % 2 ? ('dark' as const) : ('light' as const), phone: true })),
  ];
  const errors: string[] = [];
  try {
    for (const { look, theme, phone } of combos) {
      await ok(request.put('/api/profile/look', { data: { look } }));
      const ctx = await browser.newContext({ baseURL, viewport: phone ? PHONE : { width: 1280, height: 860 }, ...(phone ? { hasTouch: true, isMobile: true } : {}) });
      await setTheme(ctx, baseURL!, theme);
      const page = await ctx.newPage();
      page.on('pageerror', (e) => errors.push(`${page.url()} pageerror ${e.message}`));
      page.on('response', (r) => {
        if (r.status() >= 500) errors.push(`${r.status()} ${r.url()}`);
      });
      for (const { url, tab } of pages) {
        await page.goto(url, { waitUntil: 'domcontentloaded' });
        await settle(page);
        if (tab === 'group') {
          await expect(page.getByTestId('crew-group-part')).toHaveCount(2);
          await expect(page.getByTestId('crew-group-progress')).toHaveAttribute('data-done', '2');
        } else if (tab) {
          await page.getByTestId(`crew-tab-${tab}`).click();
          await expect(page.getByTestId('crew-diff')).toBeVisible();
          await settle(page);
        } else if (url.includes('/t/')) {
          await page.getByTestId('crew-pr-feedback-load').click();
          await expect(page.getByTestId('crew-pr-check')).toHaveCount(1);
          await settle(page);
        }
        await expect(page.locator('html')).toHaveAttribute('data-look', look);
        await check(page, `crew ${look} ${theme} ${phone ? 390 : 1280} ${url}${tab ? ` ${tab}` : ''}`, { tap: phone });
      }
      // El diálogo de abrir el PR, con el texto redactado desde los cambios.
      await page.goto(`/en/app/crew/t/${noPr.id}`, { waitUntil: 'domcontentloaded' });
      await settle(page);
      await page.getByTestId('crew-open-pr').click();
      await page.getByTestId('crew-pr-write').click();
      await expect(page.getByTestId('crew-pr-title')).toHaveValue('Update README.md');
      await check(page, `crew ${look} ${theme} ${phone ? 390 : 1280} pr dialog`, { tap: phone });
      await page.keyboard.press('Escape');
      await expect(page.getByTestId('crew-pr-dialog')).toBeHidden();
      // El diálogo de tarea nueva: también sin scroll lateral, y Esc lo cierra.
      await page.goto('/en/app/crew/tasks?new=1', { waitUntil: 'domcontentloaded' });
      await settle(page);
      await expect(page.getByTestId('crew-new-dialog')).toBeVisible();
      await check(page, `crew ${look} ${theme} ${phone ? 390 : 1280} new dialog`, { tap: phone });
      // Con la lista de issues de GitHub abierta.
      await page.getByTestId('crew-gh-issue-open').click();
      await expect(page.getByTestId('crew-gh-issue')).toHaveCount(2);
      await check(page, `crew ${look} ${theme} ${phone ? 390 : 1280} new dialog github issues`, { tap: phone });
      await page.keyboard.press('Escape');
      await expect(page.getByTestId('crew-gh-issues')).toBeHidden();
      // El reparto del coordinador, para revisar.
      await page.getByTestId('crew-prompt').fill(SPLIT);
      await page.getByTestId('crew-plan-open').click();
      await expect(page.getByTestId('crew-plan-part')).toHaveCount(3);
      await check(page, `crew ${look} ${theme} ${phone ? 390 : 1280} plan`, { tap: phone });
      await page.keyboard.press('Escape');
      await expect(page.getByTestId('crew-new-dialog')).toBeHidden();
      await ctx.close();
    }
  } finally {
    await request.put('/api/profile/look', { data: { look: 'current' } });
  }
  expect(errors, errors.join('\n')).toEqual([]);
});

test('clave propia del modelo: guardar desde ajustes, la tarea corre con ella, solo lectura para miembros, borrar', async ({ page, browser, baseURL }, testInfo) => {
  const KEY = `sk-ant-api03-e2e-${uid()}-workspacekey-9z9z`;
  const shots = process.env.E2E_SHOTS_DIR ?? (process.env.CI ? 'e2e-results/shots' : '');
  await page.goto('/en/app/crew/tasks', { waitUntil: 'domcontentloaded' });
  await connect(page.request);
  try {
    await page.setViewportSize({ width: 1280, height: 860 });
    await page.goto('/en/app/crew/settings', { waitUntil: 'networkidle' });
    const row = page.locator('[data-testid="crew-model-key"][data-provider="anthropic"]');
    await expect(row).toHaveAttribute('data-set', 'false');
    const input = row.getByTestId('crew-model-key-input');
    const save = row.getByTestId('crew-model-key-save');
    await expect(input).toHaveAttribute('type', 'password');
    await expect(save).toBeDisabled();

    // Una clave de otro proveedor: el error lo dice y no se guarda. Esc vacía el campo.
    await input.fill('sk-proj-not-an-anthropic-key-123456');
    await input.press('Enter');
    await expect(row.getByTestId('crew-model-key-error')).toBeVisible();
    await expect(row).toHaveAttribute('data-set', 'false');
    await input.press('Escape');
    await expect(input).toHaveValue('');

    // Enter guarda: se ve el final de la clave, nunca la clave, y la lista de arriba dice que corre con la del workspace.
    await input.fill(KEY);
    await input.press('Enter');
    await expect(row).toHaveAttribute('data-set', 'true');
    await expect(row.getByTestId('crew-model-key-meta')).toContainText('9z9z');
    await expect(input).toHaveValue('');
    expect(await page.content()).not.toContain(KEY);
    const api = await ok<{ keys: Array<{ provider: string; set: boolean }>; runner: { workspaceKeys: string[] } }>(page.request.get('/api/crew/model-keys'));
    expect(api.runner.workspaceKeys).toEqual(['anthropic']);
    expect(JSON.stringify(api)).not.toContain(KEY);
    for (const theme of ['light', 'dark'] as const) {
      await page.context().addCookies([{ name: 'zs_theme', value: theme, url: baseURL! }]);
      for (const size of [{ width: 1280, height: 860 }, { width: 390, height: 844 }]) {
        await page.setViewportSize(size);
        await page.goto('/en/app/crew/settings', { waitUntil: 'networkidle' });
        await expect(row).toHaveAttribute('data-set', 'true');
        const side = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
        expect(side, `${theme} ${size.width}: scroll lateral`).toBeLessThanOrEqual(1);
        await row.scrollIntoViewIfNeeded();
        await page.screenshot({ path: shots ? `${shots}/crew-model-keys-${theme}-${size.width}.png` : testInfo.outputPath(`model-keys-${theme}-${size.width}.png`) });
      }
    }
    await page.context().addCookies([{ name: 'zs_theme', value: 'light', url: baseURL! }]);
    await page.setViewportSize({ width: 1280, height: 860 });

    // La tarea corre con la clave del workspace: lo dice su salida y la ficha, y la clave no aparece.
    const task = await createTask(page.request, { prompt: 'Add docs' });
    await waitDone(page.request, task.id);
    const { task: done } = await ok<{ task: { log: string; keySource: string } }>(page.request.get(`/api/crew/tasks/${task.id}`));
    expect(done.keySource).toBe('workspace');
    expect(done.log).toContain("workspace's model key");
    expect(done.log).not.toContain(KEY);
    await page.goto(`/en/app/crew/t/${task.id}`, { waitUntil: 'networkidle' });
    await expect(page.getByTestId('crew-task-key-source')).toBeVisible();

    // Un miembro ve que hay una clave y no la cambia (ni por la API).
    const ctx = await member(browser, baseURL!);
    try {
      const other = await ctx.newPage();
      await other.goto('/en/app/crew/settings', { waitUntil: 'networkidle' });
      const theirs = other.locator('[data-testid="crew-model-key"][data-provider="anthropic"]');
      await expect(theirs).toHaveAttribute('data-set', 'true');
      await expect(theirs.getByTestId('crew-model-key-input')).toHaveCount(0);
      expect((await other.request.put('/api/crew/model-keys', { data: { provider: 'anthropic', key: KEY } })).status()).toBe(403);
      expect((await other.request.delete('/api/crew/model-keys?provider=anthropic')).status()).toBe(403);
    } finally {
      await ctx.close();
    }
    expect((await page.request.put('/api/crew/model-keys', { data: { provider: 'nope', key: KEY } })).status()).toBe(400);

    // Borrar pide confirmación (Esc cancela) y vuelve a la clave del servidor.
    await page.goto('/en/app/crew/settings', { waitUntil: 'networkidle' });
    await row.getByTestId('crew-model-key-remove').click();
    await page.keyboard.press('Escape');
    await expect(row).toHaveAttribute('data-set', 'true');
    await row.getByTestId('crew-model-key-remove').click();
    await page.locator('dialog[open]').getByTestId('confirm-dialog-confirm').click();
    await expect(row).toHaveAttribute('data-set', 'false');
    expect((await ok<{ runner: { workspaceKeys: string[] } }>(page.request.get('/api/crew/model-keys'))).runner.workspaceKeys).toEqual([]);
  } finally {
    await page.request.delete('/api/crew/model-keys?provider=anthropic');
  }
});

test('gasto del mes y tope: el costo de cada tarea, el tope frena tareas y seguimientos, solo lectura para miembros', async ({ page, browser, baseURL }, testInfo) => {
  test.setTimeout(600_000);
  const shots = process.env.E2E_SHOTS_DIR ?? (process.env.CI ? 'e2e-results/shots' : '');
  const spendApi = async () => (await ok<{ spend: { limitUsd: number | null; spentUsd: number; reached: boolean } }>(page.request.get('/api/crew/spend'))).spend;
  await page.goto('/en/app/crew/tasks', { waitUntil: 'domcontentloaded' });
  await connect(page.request);
  await page.request.put('/api/crew/spend', { data: { limitUsd: null } });
  try {
    // Cada tarea suma lo que gastó (el corredor de prueba: 0,42 por ronda) y la ficha lo muestra.
    const before = (await spendApi()).spentUsd;
    const task = await createTask(page.request, { prompt: 'Add docs' });
    await waitDone(page.request, task.id);
    const { task: done } = await ok<{ task: { cost: { usd: number; estimated: boolean } } }>(page.request.get(`/api/crew/tasks/${task.id}`));
    expect(done.cost).toMatchObject({ usd: 0.42, estimated: false });
    expect((await spendApi()).spentUsd).toBeCloseTo(before + 0.42, 6);
    await page.setViewportSize({ width: 1280, height: 860 });
    await page.goto(`/en/app/crew/t/${task.id}`, { waitUntil: 'networkidle' });
    await expect(page.getByTestId('crew-task-cost')).toBeVisible();

    // Ajustes: un monto que no sirve da error y no se guarda; Esc lo descarta.
    await page.goto('/en/app/crew/settings', { waitUntil: 'networkidle' });
    const spend = page.getByTestId('crew-spend');
    const input = page.getByTestId('crew-spend-input');
    await expect(spend).toHaveAttribute('data-limited', 'false');
    await expect(page.getByTestId('crew-spend-save')).toBeDisabled();
    await input.fill('ten dollars');
    await input.press('Enter');
    await expect(page.getByTestId('crew-spend-error')).toBeVisible();
    await expect(spend).toHaveAttribute('data-limited', 'false');
    await input.press('Escape');
    await expect(input).toHaveValue('');

    // Un tope por debajo de lo gastado: alcanzado, con la barra llena y el aviso.
    await input.fill('0.01');
    await input.press('Enter');
    await expect(spend).toHaveAttribute('data-reached', 'true');
    await expect(spend).toHaveAttribute('data-limited', 'true');
    await expect(page.getByTestId('crew-spend-reached')).toBeVisible();
    await expect(spend.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '100');
    expect((await spendApi()).limitUsd).toBe(0.01);

    // Con el tope alcanzado no arrancan tareas (tampoco desde el diálogo) ni seguimientos.
    const blocked = await page.request.post('/api/crew/tasks', { data: { repo: 'acme/web', prompt: 'Over the limit' } });
    expect(blocked.status()).toBe(402);
    expect(((await blocked.json()) as { error: string }).error).toBe('spend_limit_reached');
    const blockedFollow = await page.request.post(`/api/crew/tasks/${task.id}/follow-up`, { data: { prompt: 'More' } });
    expect(blockedFollow.status()).toBe(402);
    await page.goto('/en/app/crew/tasks?new=1', { waitUntil: 'networkidle' });
    await page.getByTestId('crew-repo').selectOption('acme/web');
    await page.getByTestId('crew-prompt').fill('Over the limit from the dialog.');
    await page.getByTestId('crew-start').click();
    await expect(page.getByTestId('crew-form-error')).toBeVisible();
    await expect(page).not.toHaveURL(/\/app\/crew\/t\//);
    await page.keyboard.press('Escape');

    // El estado alcanzado en los cinco aspectos, claro y oscuro, 1280 y 390, sin scroll lateral.
    const combos: Array<{ look: (typeof LOOKS)[number]; theme: 'light' | 'dark'; phone: boolean }> = [
      { look: 'current', theme: 'light', phone: false },
      { look: 'current', theme: 'dark', phone: false },
      ...LOOKS.map((look, i) => ({ look, theme: i % 2 ? ('dark' as const) : ('light' as const), phone: true })),
    ];
    try {
      for (const { look, theme, phone } of combos) {
        await ok(page.request.put('/api/profile/look', { data: { look } }));
        const ctx = await browser.newContext({ baseURL, viewport: phone ? PHONE : { width: 1280, height: 860 }, ...(phone ? { hasTouch: true, isMobile: true } : {}) });
        await setTheme(ctx, baseURL!, theme);
        const p = await ctx.newPage();
        await p.goto('/en/app/crew/settings', { waitUntil: 'domcontentloaded' });
        await settle(p);
        await expect(p.locator('html')).toHaveAttribute('data-look', look);
        await expect(p.getByTestId('crew-spend')).toHaveAttribute('data-reached', 'true');
        await check(p, `crew spend ${look} ${theme} ${phone ? 390 : 1280}`, { tap: phone });
        await p.getByTestId('crew-spend-section').scrollIntoViewIfNeeded();
        const name = `crew-spend-${look}-${theme}-${phone ? 390 : 1280}.png`;
        await p.screenshot({ path: shots ? `${shots}/${name}` : testInfo.outputPath(name) });
        await ctx.close();
      }
    } finally {
      await page.request.put('/api/profile/look', { data: { look: 'current' } });
    }

    // Un miembro ve el gasto y el tope, y no lo cambia (ni por la API).
    const ctx = await member(browser, baseURL!);
    try {
      const other = await ctx.newPage();
      await other.goto('/en/app/crew/settings', { waitUntil: 'networkidle' });
      await expect(other.getByTestId('crew-spend')).toHaveAttribute('data-reached', 'true');
      await expect(other.getByTestId('crew-spend-input')).toHaveCount(0);
      expect((await other.request.put('/api/crew/spend', { data: { limitUsd: 1000 } })).status()).toBe(403);
    } finally {
      await ctx.close();
    }

    // Subirlo deja seguir; sacarlo vuelve a sin tope.
    await page.goto('/en/app/crew/settings', { waitUntil: 'networkidle' });
    await input.fill('1000');
    await input.press('Enter');
    await expect(spend).toHaveAttribute('data-reached', 'false');
    await expect(page.getByTestId('crew-spend-meta')).toBeVisible();
    const again = await createTask(page.request, { prompt: 'Under the limit again' });
    await waitDone(page.request, again.id);
    await page.getByTestId('crew-spend-remove').click();
    await expect(spend).toHaveAttribute('data-limited', 'false');
    expect((await spendApi()).limitUsd).toBeNull();
  } finally {
    await page.request.put('/api/crew/spend', { data: { limitUsd: null } });
  }
});

test('avisos: se eligen en ajustes, y una tarea que termina deja el aviso con su link solo a la dueña', async ({ page, browser, baseURL }) => {
  await connect(page.request);
  try {
    await page.goto('/en/app/crew/settings', { waitUntil: 'networkidle' });
    const select = page.getByTestId('crew-notify-select');
    await expect(select).toHaveValue('all');
    // Solo si falla: una tarea que sale bien no avisa.
    const saved = page.waitForResponse((r) => r.url().includes('/api/crew/prefs') && r.request().method() === 'PUT');
    await select.selectOption('failed');
    expect((await saved).ok()).toBe(true);
    await expect(page.getByTestId('crew-notify')).toHaveAttribute('data-value', 'failed');
    await page.reload({ waitUntil: 'networkidle' });
    await expect(page.getByTestId('crew-notify-select')).toHaveValue('failed');

    const quiet = await createTask(page.request, { prompt: 'Add docs quietly.' });
    await waitDone(page.request, quiet.id);
    const loud = await createTask(page.request, { prompt: 'This one breaks [fail]' });
    await waitDone(page.request, loud.id, 'failed');

    // Ajustes › Avisos lleva a los avisos de Crew.
    await page.goto('/en/app/settings/notifications', { waitUntil: 'domcontentloaded' });
    await page.getByTestId('notifications-crew-link').click();
    await expect(page).toHaveURL(/\/app\/crew\/settings/);
    await expect(page.getByTestId('crew-notify-select')).toHaveValue('failed');

    // Lista o falla: la que sale bien también avisa.
    await ok(page.request.put('/api/crew/prefs', { data: { notify: 'all' } }));
    const ready = await createTask(page.request, { prompt: 'Add docs loudly.' });
    await waitDone(page.request, ready.id);

    const { rows } = await ok<{ rows: Array<{ type: string; source_id: string; href: string }> }>(page.request.get('/api/notifications?type=crew_task&limit=100'));
    const hrefsOf = (id: string) => rows.filter((n) => n.source_id === id).map((n) => n.href);
    expect(hrefsOf(quiet.id)).toEqual([]);
    expect(hrefsOf(loud.id)).toEqual([`/app/crew/t/${loud.id}`]);
    expect(hrefsOf(ready.id)).toEqual([`/app/crew/t/${ready.id}`]);

    // El link del aviso abre la tarea.
    await page.goto(`/en${hrefsOf(ready.id)[0]}`, { waitUntil: 'domcontentloaded' });
    await expect(page.getByTestId('crew-tab-changes')).toBeVisible();

    // Compartida, la compañera la ve pero no recibe el aviso.
    await ok(page.request.patch(`/api/crew/tasks/${ready.id}`, { data: { shared: true } }));
    const ctx = await member(browser, baseURL!);
    try {
      const other = await ctx.newPage();
      const theirs = await ok<{ rows: Array<{ source_id: string }> }>(other.request.get('/api/notifications?type=crew_task&limit=100'));
      expect(theirs.rows.some((n) => n.source_id === ready.id)).toBe(false);
      // Su preferencia es suya: sigue en el valor por defecto.
      expect((await ok<{ notify: string }>(other.request.get('/api/crew/prefs'))).notify).toBe('all');
    } finally {
      await ctx.close();
    }
  } finally {
    await page.request.put('/api/crew/prefs', { data: { notify: 'all' } }).catch(() => null);
  }
});

test('empezar desde un issue de GitHub: elegir de la lista o buscar, Esc cierra la lista, la tarea lo enlaza y el PR lo cierra', async ({ page }) => {
  await page.goto('/en/app/crew/tasks', { waitUntil: 'domcontentloaded' });
  await connect(page.request);
  await page.goto('/en/app/crew/tasks?new=1', { waitUntil: 'networkidle' });
  const dialog = page.getByTestId('crew-new-dialog');
  await expect(dialog).toBeVisible();
  await page.getByTestId('crew-repo').selectOption('acme/web');

  // La lista trae los issues abiertos del repo, sin el pull request que también devuelve GitHub.
  await page.getByTestId('crew-gh-issue-open').click();
  const items = page.getByTestId('crew-gh-issue');
  await expect(items).toHaveCount(2);
  await expect(items.first()).toHaveAttribute('data-number', '12');
  await expect(page.getByTestId('crew-gh-issue-search')).toBeFocused();
  // Buscar por número; algo que no está deja el vacío.
  await page.getByTestId('crew-gh-issue-search').fill('#7');
  await expect(items).toHaveCount(1);
  await expect(items.first()).toHaveAttribute('data-number', '7');
  await page.getByTestId('crew-gh-issue-search').fill('zzzz-nothing');
  await expect(page.getByTestId('crew-gh-issue-empty')).toBeVisible();
  // Esc cierra la lista y deja el diálogo abierto, con el foco en el botón que la abrió.
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('crew-gh-issues')).toBeHidden();
  await expect(dialog).toBeVisible();
  await expect(page.getByTestId('crew-gh-issue-open')).toBeFocused();

  // Elegir uno llena el título y el pedido; desvincularlo los vacía; volver a elegir.
  await page.getByTestId('crew-gh-issue-open').click();
  await items.and(page.locator('[data-number="12"]')).click();
  await expect(page.getByTestId('crew-gh-linked')).toHaveAttribute('data-number', '12');
  await expect(page.getByTestId('crew-prompt')).toHaveValue(/#12/);
  await expect(dialog.locator('input[name="title"]')).toHaveValue(/^#12 /);
  await page.getByTestId('crew-gh-issue-remove').click();
  await expect(page.getByTestId('crew-gh-linked')).toBeHidden();
  await expect(page.getByTestId('crew-prompt')).toHaveValue('');
  await page.getByTestId('crew-gh-issue-open').click();
  await items.and(page.locator('[data-number="12"]')).click();
  await expect(page.getByTestId('crew-gh-linked')).toHaveAttribute('data-number', '12');

  await page.getByTestId('crew-start').click();
  await expect(page).toHaveURL(/\/app\/crew\/t\/[0-9a-f-]{36}$/);
  const id = page.url().split('/').pop()!;
  await expect(page.getByTestId('crew-gh-issue-link')).toHaveAttribute('href', 'https://github.com/acme/web/issues/12');
  await expect(page.getByTestId('crew-branch')).toContainText('crew/12-');
  expect((await sql('SELECT gh_issue FROM crew_tasks WHERE id = ?', [id]))[0].gh_issue).toBe(12);
  await expect(page.getByTestId('crew-status').first()).toHaveAttribute('data-status', 'done', { timeout: 30_000 });

  // Un número que no existe en el repo no crea la tarea.
  const bad = await page.request.post('/api/crew/tasks', { data: { repo: 'acme/web', githubIssue: 404 } });
  expect(bad.status()).toBe(404);
  expect(((await bad.json()) as { error: string }).error).toBe('gh_issue_not_found');
  // Sin pedido escrito, el pedido es el del issue.
  const { task } = await ok<{ task: { ghIssue: number; prompt: string } }>(page.request.post('/api/crew/tasks', { data: { repo: 'acme/web', githubIssue: 7 } }));
  expect(task.ghIssue).toBe(7);
  expect(task.prompt).toMatch(/^GitHub issue #7: /);
});
