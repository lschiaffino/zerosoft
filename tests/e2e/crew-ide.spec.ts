import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { PHONE, check, setTheme, settle } from './responsive-audit';

/**
 * Crew como Orca: workspaces (repo + rama + VM) a la izquierda con su actividad, paneles divididos con pestañas de
 * agente, terminal, cambios y PR. Con el corredor falso (CREW_RUNNER_FAKE=1) la terminal hace eco, imprime con
 * colores y el "agente" trabaja ~1,5 s por pedido y deja un cambio en README.md; GitHub es el falso de Fleet.
 * Selectores: testids, roles y data-*.
 */
test.setTimeout(240_000);

const uid = () => Math.random().toString(36).slice(2, 8);
const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;

async function ok<T = Record<string, unknown>>(res: Promise<import('@playwright/test').APIResponse>): Promise<T> {
  const r = await res;
  expect(r.ok(), `${r.url()} → ${r.status()} ${await r.text().catch(() => '')}`).toBe(true);
  return (await r.json().catch(() => ({}))) as T;
}

async function connect(request: APIRequestContext, repo = 'acme/web') {
  const { connections } = await ok<{ connections: Array<{ kind: string; selected: string[] }> }>(request.get('/api/fleet/connections'));
  if (connections.some((c) => c.kind === 'github' && c.selected.includes(repo))) return;
  await ok(request.post('/api/fleet/connections', { data: { kind: 'github', token: `fake-${uid()}`, repos: [repo] } }));
}

async function createWs(request: APIRequestContext, name: string, agent: 'claude-code' | 'codex' | 'opencode' | 'amp' | 'shell' = 'claude-code') {
  const { workspace } = await ok<{ workspace: { id: string } }>(request.post('/api/crew/workspaces', { data: { repo: 'acme/web', name, agent } }));
  await expect
    .poll(async () => ((await (await request.get(`/api/crew/workspaces/${workspace.id}`)).json()) as { workspace?: { status: string } }).workspace?.status, { timeout: 30_000 })
    .toBe('ready');
  return workspace.id;
}

const view = (page: Page, id: string) => page.locator(`[data-testid="crew-wsview"][data-ws="${id}"]`);
const row = (page: Page, id: string) => page.locator(`[data-testid="crew-ws-row"][data-ws="${id}"]`);

/** Escribe en una terminal como una persona: clic para darle el foco y teclas. */
async function typeIn(page: Page, term: import('@playwright/test').Locator, text: string) {
  await expect(term).toHaveAttribute('data-ready', 'true', { timeout: 60_000 });
  await term.click();
  await page.keyboard.type(text);
  await page.keyboard.press('Enter');
}

test('crear un workspace, hablarle al agente, ver los cambios con notas y abrir el PR', async ({ page }) => {
  await page.goto('/en/app/crew', { waitUntil: 'domcontentloaded' });
  await connect(page.request);
  await page.goto('/en/app/crew?new=1', { waitUntil: 'domcontentloaded' });
  const dialog = page.getByTestId('crew-ws-dialog');
  await expect(dialog).toBeVisible();
  // Esc cierra el diálogo.
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await page.getByTestId('crew-ws-new').first().click();
  const name = `Login fix ${uid()}`;
  await page.getByTestId('crew-ws-name').fill(name);
  await page.getByTestId('crew-ws-repo').selectOption('acme/web');
  await page.getByTestId('crew-ws-agent').selectOption('claude-code');
  await page.getByTestId('crew-ws-create').click();
  // next dev compila la ruta la primera vez: más margen que el de siempre.
  await expect(dialog).toBeHidden({ timeout: 90_000 });

  // Fila de progreso mientras se arma la VM y después lista, en el grupo del repo.
  const r = page.getByTestId('crew-ws-row').filter({ hasText: name });
  await expect(r).toHaveCount(1);
  const id = (await r.getAttribute('data-ws'))!;
  await expect(page).toHaveURL(new RegExp(`[?&]w=${id}`));
  await expect(page.getByTestId('crew-repo').filter({ hasText: 'acme/web' })).toBeVisible();
  await expect(row(page, id)).toHaveAttribute('data-status', 'idle', { timeout: 30_000 });
  await expect(view(page, id).getByTestId('crew-ws-branch')).toContainText('main → crew/login-fix-');

  // La pestaña del agente: banner con color, se le escribe y trabaja; después espera.
  const agent = view(page, id).locator('[data-testid="crew-term"][data-kind="agent"]');
  await expect(agent).toContainText('Claude Code', { timeout: 30_000 });
  await typeIn(page, agent, 'Add a getting started section');
  await expect(row(page, id)).toHaveAttribute('data-status', 'working');
  await expect(agent).toContainText('Done.', { timeout: 15_000 });
  await expect(row(page, id)).toHaveAttribute('data-status', 'waiting', { timeout: 10_000 });
  // El color sale de verdad (xterm pinta los colores ANSI como clases).
  await expect(agent.locator('[class*="xterm-fg-"]').first()).toBeVisible();

  // Cambios: el diff de la VM, una nota en una línea y mandársela al agente.
  await view(page, id).getByTestId('crew-add-tab').click();
  await page.getByRole('menuitem', { name: 'Changes' }).click();
  const changes = view(page, id).getByTestId('crew-changes');
  await expect(changes.getByTestId('crew-changes-summary')).toHaveText('1 changed file');
  await expect(changes.getByTestId('crew-diff')).toBeVisible();
  // Una nota sobre dos líneas (la primera y la de abajo): el pedido dice dónde empieza y dónde termina.
  await changes.getByTestId('crew-note-add').first().click();
  await changes.getByTestId('crew-note-grow-down').click();
  await expect(changes.getByTestId('crew-note-lines')).toHaveAttribute('data-to', '2');
  await changes.getByTestId('crew-note-input').fill('Say how to run the tests');
  await changes.getByTestId('crew-note-save').click();
  await expect(changes.getByTestId('crew-note')).toHaveAttribute('data-from', '1');
  await changes.getByTestId('crew-notes-send').click();
  // Vuelve a la pestaña del agente con las notas pegadas como un solo pedido.
  await expect(agent).toBeVisible();
  await expect(agent).toContainText('Address these review notes', { timeout: 15_000 });
  await expect(agent).toContainText('from line 1 to line 2');
  await expect(changes.getByTestId('crew-notes-send')).toHaveCount(0);

  // Pull request: abrirlo desde el servidor con el GitHub de Fleet.
  await view(page, id).getByTestId('crew-add-tab').click();
  await page.getByRole('menuitem', { name: 'Pull request' }).click();
  const pr = view(page, id).getByTestId('crew-pr-tab');
  await pr.getByTestId('crew-pr-title').fill(`Getting started ${uid()}`);
  await pr.getByTestId('crew-ws-open-pr').click();
  await expect(pr.getByTestId('crew-ws-pr-link')).toHaveAttribute('href', /^https:\/\/github\.com\/acme\/web\/pull\/\d+$/);
  await pr.getByTestId('crew-ws-push').click();
  await expect(pr.getByTestId('crew-pr-done')).toBeVisible();
  // Los checks en rojo del PR al agente.
  await pr.getByTestId('crew-pr-feedback-load').click();
  await expect(pr.getByTestId('crew-pr-check')).toHaveCount(1);
  await pr.getByTestId('crew-pr-feedback-send').click();
  await expect(agent).toContainText('pull request', { timeout: 15_000 });

  // Otra persona del workspace no lo ve (ni por id).
  const other = await page.context().browser()!.newContext({ baseURL: new URL(page.url()).origin });
  await other.addCookies([{ name: 'zs_e2e_as', value: `crew-ide-${uid()}@darwin-e2e.io`, url: new URL(page.url()).origin }]);
  const res = await other.request.get(`/api/crew/workspaces/${id}`);
  expect([401, 404]).toContain(res.status());
  await other.close();
});

test('con un workspace listo abierto, la red queda quieta (sin pedidos de fondo)', async ({ page }) => {
  await page.goto('/en/app/crew', { waitUntil: 'domcontentloaded' });
  await connect(page.request);
  const id = await createWs(page.request, `Quiet ${uid()}`, 'shell');
  await page.goto(`/en/app/crew?w=${id}`, { waitUntil: 'load' });
  await expect(view(page, id).locator('[data-testid="crew-term"]').first()).toHaveAttribute('data-ready', 'true', { timeout: 60_000 });
  await expect(view(page, id).locator('[data-testid="crew-term"]').first()).toContainText('crew', { timeout: 30_000 });
  // La terminal pide seguido solo mientras algo imprime (~3 s): después, en 4 s, ningún pedido a la API de Crew.
  await page.waitForTimeout(6000);
  const seen: string[] = [];
  const onReq = (q: import('@playwright/test').Request) => {
    const u = new URL(q.url());
    if (u.pathname.startsWith('/api/crew/')) seen.push(`${q.method()} ${u.pathname}${u.search}`);
  };
  page.on('request', onReq);
  await page.waitForTimeout(4000);
  page.off('request', onReq);
  expect(seen, seen.join('\n')).toEqual([]);
});

test('workspace desde un issue de GitHub o de Track: nombre y pedido salen del issue y el agente arranca con él', async ({ page }) => {
  await page.goto('/en/app/crew', { waitUntil: 'domcontentloaded' });
  await connect(page.request);

  // GitHub: elegir #12 en el diálogo da el nombre; el workspace muestra el issue y el agente arranca trabajándolo.
  await page.goto('/en/app/crew?new=1', { waitUntil: 'domcontentloaded' });
  const dialog = page.getByTestId('crew-ws-dialog');
  await expect(dialog).toBeVisible({ timeout: 90_000 });
  await page.getByTestId('crew-ws-repo').selectOption('acme/web');
  await page.getByTestId('crew-ws-gh-open').click();
  await page.getByTestId('crew-gh-issue').and(page.locator('[data-number="12"]')).click();
  await expect(page.getByTestId('crew-ws-gh-linked')).toHaveAttribute('data-number', '12');
  await expect(page.getByTestId('crew-ws-name')).toHaveValue(/^#12 /);
  await page.getByTestId('crew-ws-agent').selectOption('claude-code');
  await page.getByTestId('crew-ws-create').click();
  await expect(dialog).toBeHidden({ timeout: 90_000 });
  const r = page.getByTestId('crew-ws-row').filter({ hasText: '#12' }).first();
  const id = (await r.getAttribute('data-ws'))!;
  await expect(row(page, id)).toHaveAttribute('data-status', 'idle', { timeout: 30_000 });
  await expect(view(page, id).getByTestId('crew-ws-issue')).toHaveAttribute('href', 'https://github.com/acme/web/issues/12');
  const agent = view(page, id).locator('[data-testid="crew-term"][data-kind="agent"]');
  await expect(agent).toContainText('Claude Code', { timeout: 30_000 });
  // Sin clic: el agente arranca con el pedido del issue y no hay barra para mandarlo.
  await expect(agent).toContainText('Added a line for: GitHub issue #12', { timeout: 20_000 });
  await expect(agent).toContainText('Done.', { timeout: 15_000 });
  await expect(view(page, id).getByTestId('crew-ws-seed')).toHaveCount(0);
  const got = await ok<{ workspace: { ghIssue: number; seedPrompt: string } }>(page.request.get(`/api/crew/workspaces/${id}`));
  expect(got.workspace.ghIssue).toBe(12);
  expect(got.workspace.seedPrompt).toBe('');
  // Una sola ronda: el pedido se consume al arrancar el agente.
  await page.waitForTimeout(2000);
  expect((await agent.innerText()).match(/Added a line for: GitHub issue #12/g)).toHaveLength(1);

  // Track: el link del issue abre el diálogo lleno y el agente arranca con el issue de Track.
  const project = await ok<{ id: string }>(page.request.post('/api/track/projects', { data: { name: `Crew ws ${uid()}` } }));
  const title = `Fix the logout flow ${uid()}`;
  const created = await ok<{ id: string }>(page.request.post(`/api/track/projects/${project.id}/issues`, { data: { title } }));
  const issue = await ok<{ identifier: string }>(page.request.get(`/api/track/issues/${created.id}`));
  await page.goto(`/en/app/crew?new=1&issue=${issue.identifier}`, { waitUntil: 'domcontentloaded' });
  await expect(dialog).toBeVisible({ timeout: 90_000 });
  await expect(page.getByTestId('crew-ws-from-issue')).toContainText(issue.identifier);
  await expect(page.getByTestId('crew-ws-name')).toHaveValue(new RegExp(issue.identifier));
  await page.getByTestId('crew-ws-agent').selectOption('claude-code');
  await page.getByTestId('crew-ws-create').click();
  await expect(dialog).toBeHidden({ timeout: 90_000 });
  await expect(page).not.toHaveURL(/issue=/);
  const tr = page.getByTestId('crew-ws-row').filter({ hasText: issue.identifier }).first();
  const tid = (await tr.getAttribute('data-ws'))!;
  await expect(row(page, tid)).toHaveAttribute('data-status', 'idle', { timeout: 30_000 });
  const tagent = view(page, tid).locator('[data-testid="crew-term"][data-kind="agent"]');
  await expect(tagent).toContainText(`Added a line for: ${issue.identifier}`, { timeout: 30_000 });
  const tgot = await ok<{ workspace: { trackIssueId: string; seedPrompt: string } }>(page.request.get(`/api/crew/workspaces/${tid}`));
  expect(tgot.workspace.trackIssueId).toBe(created.id);
  expect(tgot.workspace.seedPrompt).toBe('');
  // El issue de Track no es de otro: uno que no existe no deja crear.
  const bad = await page.request.post('/api/crew/workspaces', { data: { repo: 'acme/web', trackIssueId: 'NOPE-999999' } });
  expect(bad.status()).toBe(404);
  // GitHub y Track a la vez, no.
  const both = await page.request.post('/api/crew/workspaces', { data: { repo: 'acme/web', trackIssueId: created.id, githubIssue: 12 } });
  expect(both.status()).toBe(400);
});

test('paneles divididos: dividir, escribir en las dos terminales, arrastrar una pestaña, cambiar el tamaño y que quede guardado', async ({ page }) => {
  await page.goto('/en/app/crew', { waitUntil: 'domcontentloaded' });
  await connect(page.request);
  const id = await createWs(page.request, `Panes ${uid()}`);
  await page.goto(`/en/app/crew?w=${id}`, { waitUntil: 'domcontentloaded' });
  const v = view(page, id);
  await expect(v.getByTestId('crew-pane')).toHaveCount(1);

  // Dividir a la derecha: una terminal nueva al lado del agente; los dos se ven a la vez.
  await v.getByTestId('crew-split-right').click();
  await expect(v.getByTestId('crew-pane')).toHaveCount(2);
  const shell = v.locator('[data-testid="crew-term"][data-kind="terminal"]');
  const agent = v.locator('[data-testid="crew-term"][data-kind="agent"]');
  await expect(agent).toBeVisible();
  await expect(shell).toBeVisible();
  const [a, b] = [await agent.boundingBox(), await shell.boundingBox()];
  expect(a!.x + a!.width).toBeLessThanOrEqual(b!.x + 2);

  // Escribir en la terminal: eco, comando con color, tamaño real de la terminal y Ctrl+C.
  await typeIn(page, shell, 'echo hello crew');
  await expect(shell).toContainText('hello crew');
  await typeIn(page, shell, 'size');
  await expect(shell).toContainText(/\d+x\d+/);
  await page.keyboard.type('sleep forever');
  await page.keyboard.press('Control+c');
  await expect(shell).toContainText('^C');
  // Y al agente, en el otro panel, a la vez.
  await typeIn(page, agent, 'Write a test [slow]');
  await expect(row(page, id)).toHaveAttribute('data-status', 'working');
  await typeIn(page, shell, 'pwd');
  await expect(shell).toContainText('/vercel/sandbox');

  // El divisor con el teclado cambia el tamaño.
  const divider = v.getByTestId('crew-divider');
  const before = Number(await divider.getAttribute('aria-valuenow'));
  await divider.focus();
  await page.keyboard.press('Shift+ArrowRight');
  await expect.poll(async () => Number(await divider.getAttribute('aria-valuenow'))).toBeGreaterThan(before);

  // Arrastrar la pestaña de la terminal al borde de abajo del panel del agente: divide abajo.
  // Arrastre HTML5 con un DataTransfer de verdad: dragstart en la pestaña, dragover y drop cerca del borde de abajo.
  await page.evaluate(() => {
    const tabEl = document.querySelector('[data-testid="crew-tab"][data-kind="terminal"] [role="tab"]')!;
    const body = document.querySelector('[data-testid="crew-pane"] .cw-leaf-body')!;
    const r = body.getBoundingClientRect();
    const dt = new DataTransfer();
    const at = { clientX: r.left + r.width / 2, clientY: r.bottom - 6, bubbles: true, cancelable: true, dataTransfer: dt };
    tabEl.dispatchEvent(new DragEvent('dragstart', { bubbles: true, cancelable: true, dataTransfer: dt }));
    body.dispatchEvent(new DragEvent('dragover', at));
    body.dispatchEvent(new DragEvent('drop', at));
    tabEl.dispatchEvent(new DragEvent('dragend', { bubbles: true, dataTransfer: dt }));
  });
  await expect(v.locator('.cw-split[data-dir="col"]')).toHaveCount(1);
  await expect(v.getByTestId('crew-pane')).toHaveCount(2);
  // La terminal siguió viva (su salida sigue ahí).
  await expect(shell).toContainText('/vercel/sandbox');

  // Atajos: pestaña nueva con Alt+Shift+T y recorrer pestañas.
  await page.locator('body').click({ position: { x: 5, y: 5 } }).catch(() => {});
  await page.keyboard.press('Alt+Shift+KeyT');
  await expect(v.locator('[data-testid="crew-tab"][data-kind="terminal"]')).toHaveCount(2);

  // El árbol queda guardado en este navegador: recargar lo trae igual.
  await page.reload({ waitUntil: 'domcontentloaded' });
  await expect(view(page, id).getByTestId('crew-pane')).toHaveCount(2);
  await expect(view(page, id).locator('.cw-split[data-dir="col"]')).toHaveCount(1);
  await expect(view(page, id).locator('[data-testid="crew-tab"][data-kind="terminal"]')).toHaveCount(2);
  // Y la salida de antes vuelve (se reengancha a la sesión).
  await expect(view(page, id).locator('[data-testid="crew-term"][data-kind="agent"]')).toContainText('Write a test');

  // Cerrar una pestaña cierra su panel si queda vacío.
  const closes = view(page, id).locator('[data-testid="crew-tab"][data-kind="terminal"] [data-testid="crew-tab-close"]');
  await closes.first().click();
  await closes.first().click();
  await expect(view(page, id).getByTestId('crew-pane')).toHaveCount(1);
});

test('varios workspaces a la vez: cambiar de uno a otro, saltar con Ctrl+J, negrita si algo pasó mientras no mirabas', async ({ page }) => {
  await page.goto('/en/app/crew', { waitUntil: 'domcontentloaded' });
  await connect(page.request);
  const a = await createWs(page.request, `Alpha ${uid()}`);
  const b = await createWs(page.request, `Beta ${uid()}`, 'shell');
  await page.goto(`/en/app/crew?w=${a}`, { waitUntil: 'domcontentloaded' });

  // A: el agente arranca un pedido largo.
  const agentA = view(page, a).locator('[data-testid="crew-term"][data-kind="agent"]');
  await typeIn(page, agentA, 'Refactor the router [slow]');
  await expect(row(page, a)).toHaveAttribute('data-status', 'working');

  // Cambiar a B desde la lista: su propio árbol (solo terminal) y A sigue trabajando.
  await row(page, b).locator('.cw-ws-main').click();
  await expect(page).toHaveURL(new RegExp(`[?&]w=${b}`));
  await expect(view(page, a)).toBeHidden();
  await expect(view(page, b)).toBeVisible();
  await expect(view(page, b).locator('[data-testid="crew-term"]')).toHaveAttribute('data-kind', 'terminal');
  await expect(row(page, b)).toHaveAttribute('data-active', 'true');
  await typeIn(page, view(page, b).locator('[data-testid="crew-term"]'), 'ls');
  await expect(view(page, b).locator('[data-testid="crew-term"]')).toContainText('README.md');

  // A termina mientras miramos B: queda en negrita y "te espera".
  await expect(row(page, a)).toHaveAttribute('data-status', 'waiting', { timeout: 20_000 });
  await expect(row(page, a)).toHaveAttribute('data-unread', 'true');

  // Ctrl+J: saltar a A escribiendo su nombre; deja de estar en negrita.
  await page.keyboard.press('Control+j');
  const jump = page.getByTestId('crew-jump');
  await expect(jump).toBeVisible();
  await page.getByTestId('crew-jump-input').fill('alpha');
  await page.keyboard.press('Enter');
  await expect(jump).toBeHidden();
  await expect(view(page, a)).toBeVisible();
  await expect(row(page, a)).toHaveAttribute('data-unread', 'false');
  await expect(agentA).toContainText('Done.');

  // Alt+Shift+↓ pasa al siguiente.
  await page.keyboard.press('Alt+Shift+ArrowDown');
  await expect(view(page, a)).toBeHidden();
});

test('fuera de la página: el agente que pasa a esperarte avisa una vez en la bandeja; mirándola, no', async ({ page }) => {
  await page.goto('/en/app/crew', { waitUntil: 'domcontentloaded' });
  await connect(page.request);
  await ok(page.request.put('/api/crew/prefs', { data: { notify: 'all' } }));
  const id = await createWs(page.request, `Away ${uid()}`);
  const notices = async () => {
    const { rows } = await ok<{ rows: Array<{ source_id: string; href: string; title: string }> }>(page.request.get('/api/notifications?type=crew_task&limit=100'));
    return rows.filter((n) => n.source_id === id);
  };
  await page.goto(`/en/app/crew?w=${id}`, { waitUntil: 'domcontentloaded' });
  const agent = view(page, id).locator('[data-testid="crew-term"][data-kind="agent"]');
  await expect(agent).toContainText('Claude Code', { timeout: 60_000 });

  // Mirando la página: espera, pero sin aviso afuera.
  await typeIn(page, agent, 'Add a getting started section');
  await expect(row(page, id)).toHaveAttribute('data-status', 'waiting', { timeout: 20_000 });
  await page.waitForTimeout(1500);
  expect(await notices()).toEqual([]);

  // En otra pestaña u otra app (la página pierde el foco): al pasar a esperarte, un aviso con link al workspace.
  const attention = page.waitForResponse((r) => r.url().includes(`/api/crew/workspaces/${id}/attention`));
  await typeIn(page, agent, 'Now add a license section');
  await expect(row(page, id)).toHaveAttribute('data-status', 'working');
  await page.evaluate(() => {
    document.hasFocus = () => false;
  });
  await expect(row(page, id)).toHaveAttribute('data-status', 'waiting', { timeout: 20_000 });
  expect((await (await attention).json()).sent).toBe(true);
  await expect.poll(async () => (await notices()).map((n) => n.href)).toEqual([`/app/crew?w=${id}`]);

  // Uno solo mientras siga sin leer, aunque vuelva a esperarte.
  await typeIn(page, agent, 'And a changelog');
  await expect(row(page, id)).toHaveAttribute('data-status', 'waiting', { timeout: 20_000 });
  await page.waitForTimeout(1500);
  expect(await notices()).toHaveLength(1);

  // Otra persona no puede disparar el aviso de un workspace ajeno.
  const bad = await page.request.post('/api/crew/workspaces/not-a-workspace/attention', { data: { state: 'waiting' } });
  expect(bad.status()).toBe(404);
});

test('vista previa privada: elegir el puerto, verla por el host propio con un pase, recargar, apagarla; afuera no entra', async ({ page, browser }) => {
  await page.goto('/en/app/crew', { waitUntil: 'domcontentloaded' });
  await connect(page.request);
  const id = await createWs(page.request, `Preview ${uid()}`, 'shell');
  await page.goto(`/en/app/crew?w=${id}`, { waitUntil: 'domcontentloaded' });
  await expect(view(page, id).getByTestId('crew-ws-branch')).toBeVisible({ timeout: 60_000 });
  await view(page, id).getByTestId('crew-add-tab').click();
  await page.getByRole('menuitem', { name: 'Preview' }).click();
  const preview = view(page, id).getByTestId('crew-preview');
  await expect(preview).toBeVisible();
  // Apagada: cómo levantar el dev server y el puerto propuesto. next dev compila la ruta la primera vez.
  await expect(preview).toContainText('npm run dev', { timeout: 60_000 });
  await expect(preview.getByTestId('crew-preview-port')).toHaveValue('3000');
  await expect(preview.getByTestId('crew-preview-frame')).toHaveCount(0);

  // Un puerto del sistema no; uno bueno muestra el marco por el host privado, con el aviso de que solo lo ves vos.
  await preview.getByTestId('crew-preview-port').fill('80');
  await preview.getByTestId('crew-preview-show').click();
  await expect(preview.getByRole('alert')).toContainText('1024');
  await preview.getByTestId('crew-preview-port').fill('5173');
  const entered = page.waitForResponse((r) => r.url().includes('/__zs_preview/enter'));
  await preview.getByTestId('crew-preview-show').click();
  // next dev compila las rutas la primera vez (en CI, con build, es enseguida).
  await expect(preview).toHaveAttribute('data-port', '5173', { timeout: 60_000 });
  await expect(preview.getByTestId('crew-preview-private')).toBeVisible();
  const frame = preview.getByTestId('crew-preview-frame');
  const src = (await frame.getAttribute('src')) ?? '';
  expect(src).toMatch(/^http:\/\/crew-preview\.localhost:\d+\/__zs_preview\/enter\?t=/);
  expect(src).not.toContain('vercel.run');
  expect(await frame.getAttribute('sandbox')).toContain('allow-scripts');
  // La entrada deja la cookie del host de la vista previa y ya trae la CSP con sandbox (ningún header de la app la pisa).
  const enter = await entered;
  expect(enter.status()).toBe(303);
  expect((await enter.allHeaders())['content-security-policy']).toContain('sandbox allow-scripts');
  await expect(page.frameLocator(`[data-ws="${id}"] [data-testid="crew-preview-frame"]`).getByRole('heading')).toHaveText('Preview on port 5173', { timeout: 60_000 });
  await expect(preview.getByTestId('crew-preview-show')).toHaveText('Reload');

  // Otra persona con la dirección del host de la vista previa (sin la cookie): 401; el pase ya usado tampoco entra.
  const origin = new URL(src).origin;
  const outsider = await browser.newContext();
  const stranger = await outsider.newPage();
  expect((await stranger.goto(`${origin}/`))?.status()).toBe(401);
  expect((await stranger.goto(src))?.status()).toBe(401);
  await outsider.close();

  // Queda en la VM: al volver a la página sigue prendida.
  await page.reload({ waitUntil: 'domcontentloaded' });
  await expect(view(page, id).getByTestId('crew-preview')).toHaveAttribute('data-port', '5173', { timeout: 60_000 });

  // Apagarla.
  await view(page, id).getByTestId('crew-preview-stop').click();
  await expect(view(page, id).getByTestId('crew-preview')).toHaveAttribute('data-port', '');
  await expect(view(page, id).getByTestId('crew-preview-frame')).toHaveCount(0);
  const got = await ok<{ preview: unknown }>(page.request.get(`/api/crew/workspaces/${id}/preview`));
  expect(got.preview).toBeNull();
  // Solo puertos válidos y solo en un workspace propio.
  expect((await page.request.put(`/api/crew/workspaces/${id}/preview`, { data: { port: 22 } })).status()).toBe(400);
  expect((await page.request.put('/api/crew/workspaces/not-mine/preview', { data: { port: 3000 } })).status()).toBe(403);
});

test('chat: la conversación del agente como mensajes, escribirle desde el chat sin cambiar de pestaña', async ({ page }) => {
  await page.goto('/en/app/crew', { waitUntil: 'domcontentloaded' });
  await connect(page.request);
  const id = await createWs(page.request, `Chat ${uid()}`);
  await page.goto(`/en/app/crew?w=${id}`, { waitUntil: 'domcontentloaded' });
  const agent = view(page, id).locator('[data-testid="crew-term"][data-kind="agent"]');
  await expect(agent).toContainText('Claude Code', { timeout: 60_000 });
  await typeIn(page, agent, 'Add a getting started section');
  await expect(agent).toContainText('Done.', { timeout: 20_000 });

  await view(page, id).getByTestId('crew-add-tab').click();
  await page.getByRole('menuitem', { name: 'Chat' }).click();
  const chat = view(page, id).getByTestId('crew-chat');
  const msgs = chat.getByTestId('crew-chat-msg');
  // next dev compila la ruta la primera vez.
  await expect(msgs.first()).toBeVisible({ timeout: 60_000 });
  await expect(msgs.and(page.locator('[data-role="user"]')).first()).toContainText('Add a getting started section');
  const tool = msgs.and(page.locator('[data-role="tool"]')).first();
  await expect(tool.locator('.cw-chat-tool')).toHaveText('Edit README.md');
  // El diff de la edición, cerrado con el archivo y lo que sumó; abierto, la línea agregada.
  const diff = tool.getByTestId('crew-chat-diff');
  await expect(diff).toContainText('+1');
  await diff.locator('summary').click();
  await expect(diff.locator('tr.is-add')).toContainText('Add a getting started section');
  await expect(msgs.and(page.locator('[data-role="agent"]')).first()).toContainText('Done. Changed README.md.');

  // Escribirle desde el chat: va a la terminal del agente y la respuesta aparece acá, sin salir del chat.
  await chat.getByTestId('crew-chat-input').fill('Now add a license section');
  await chat.getByTestId('crew-chat-input').press('Enter');
  await expect(chat.getByTestId('crew-chat-input')).toHaveValue('');
  await expect(chat).toBeVisible();
  await expect(msgs.and(page.locator('[data-role="user"]'))).toHaveCount(2, { timeout: 20_000 });
  await expect(msgs.and(page.locator('[data-role="agent"]'))).toHaveCount(2, { timeout: 20_000 });
  await expect(chat).toBeVisible();

  // Una sesión anterior: se lee (con su diff, sin el cuadro para escribir) y se retoma en una pestaña de agente nueva.
  const picker = chat.getByTestId('crew-chat-session');
  await expect(picker.locator('option')).toHaveCount(3, { timeout: 20_000 });
  const old = await picker.locator('option', { hasText: 'Fix the typo' }).getAttribute('value');
  await picker.selectOption(old ?? '');
  await expect(chat).toHaveAttribute('data-session', old ?? 'x');
  await expect(msgs.and(page.locator('[data-role="user"]'))).toHaveCount(1, { timeout: 20_000 });
  await expect(msgs.and(page.locator('[data-role="user"]'))).toContainText('Fix the typo in the README title');
  await expect(chat.getByTestId('crew-chat-input')).toHaveCount(0);
  await chat.getByTestId('crew-chat-diff').locator('summary').click();
  await expect(chat.getByTestId('crew-chat-diff').locator('tr.is-del')).toContainText('# Projct');
  await chat.getByTestId('crew-chat-resume').click();
  const resumed = view(page, id).locator(`[data-testid="crew-term"][data-resume="${old}"]`);
  await expect(resumed).toContainText(`Resumed session ${(old ?? '').slice(0, 8)}`, { timeout: 30_000 });
  // De vuelta al chat: la sesión actual otra vez, con el cuadro para escribir.
  await view(page, id).locator('[data-testid="crew-tab"][data-kind="chat"] [role="tab"]').click();
  await chat.getByTestId('crew-chat-back').click();
  await expect(chat.getByTestId('crew-chat-input')).toBeVisible();

  // Sin scroll lateral en el teléfono con el chat abierto.
  await page.setViewportSize({ width: 390, height: 800 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  // Solo la dueña, y solo ids de sesión válidos.
  expect((await page.request.get('/api/crew/workspaces/not-mine/chat')).status()).toBe(404);
  expect((await page.request.get(`/api/crew/workspaces/${id}/chat?session=../etc`)).status()).toBe(400);
});

test('archivos: la lista del repo, editar y guardar, vista previa de Markdown, imágenes y PDFs; sin pisar lo del agente', async ({ page }) => {
  await page.goto('/en/app/crew', { waitUntil: 'domcontentloaded' });
  await connect(page.request);
  const id = await createWs(page.request, `Files ${uid()}`);
  await page.goto(`/en/app/crew?w=${id}`, { waitUntil: 'domcontentloaded' });
  // Con next dev la vista se vuelve a pintar mientras compila: reintentar abrir el menú si el ítem se desprendió.
  await expect(async () => {
    await view(page, id).getByTestId('crew-add-tab').click();
    await page.getByRole('menuitem', { name: 'Files' }).click({ timeout: 5_000 });
  }).toPass({ timeout: 90_000 });
  const files = view(page, id).getByTestId('crew-files');
  const items = files.getByTestId('crew-files-item');
  // next dev compila la ruta la primera vez.
  await expect(items.first()).toBeVisible({ timeout: 60_000 });
  await files.getByTestId('crew-files-filter').fill('read');
  await expect(items).toHaveText(['README.md']);

  // Un Markdown abre en vista previa (HTML seguro), se edita y se guarda con Cmd/Ctrl+S.
  await items.first().click();
  await expect(files.getByTestId('crew-files-md').locator('h1')).toHaveText('Project', { timeout: 20_000 });
  await files.getByTestId('crew-files-edit').click();
  const editor = files.getByTestId('crew-files-editor');
  await expect(editor).toHaveValue(/# Project/);
  await editor.fill(`${await editor.inputValue()}\n## Saved from Crew\n`);
  await editor.press('ControlOrMeta+s');
  await expect(files.getByTestId('crew-files-saved')).toBeVisible({ timeout: 20_000 });
  await files.getByTestId('crew-files-preview').click();
  await expect(files.getByTestId('crew-files-md').locator('h2').last()).toHaveText('Saved from Crew');
  // Lo guardado está en el repo: recargar lo trae de nuevo.
  await files.getByTestId('crew-files-reload').click();
  await expect(files.getByTestId('crew-files-md')).toContainText('Saved from Crew');

  // Guardar con una versión vieja (el agente lo cambió en el medio): 409 y no se pisa.
  const read = await (await page.request.get(`/api/crew/workspaces/${id}/files?path=README.md`)).json();
  expect((await page.request.put(`/api/crew/workspaces/${id}/files`, { data: { path: 'README.md', content: 'x', base: read.file.sha } })).status()).toBe(200);
  expect((await page.request.put(`/api/crew/workspaces/${id}/files`, { data: { path: 'README.md', content: 'y', base: read.file.sha } })).status()).toBe(409);
  expect((await page.request.get(`/api/crew/workspaces/${id}/files?path=../../etc/passwd`)).status()).toBe(400);
  expect((await page.request.get('/api/crew/workspaces/not-mine/files')).status()).toBe(404);

  // Una imagen se ve.
  await files.getByTestId('crew-files-filter').fill('logo');
  await items.first().click();
  await expect(files.getByTestId('crew-files-image')).toHaveAttribute('src', /^data:image\/png;base64,/, { timeout: 20_000 });

  // Un PDF se dibuja con pdf.js, una página por canvas, y se puede descargar.
  await files.getByTestId('crew-files-filter').fill('guide.pdf');
  await items.first().click();
  const pdf = files.getByTestId('crew-files-pdf');
  await expect(pdf).toHaveAttribute('data-pages', '2', { timeout: 60_000 });
  await expect(pdf.locator('[data-testid="crew-files-pdf-canvas"][data-drawn="true"]').first()).toBeVisible({ timeout: 30_000 });
  await expect(files.getByTestId('crew-files-download')).toHaveAttribute('download', 'guide.pdf');
  // Un archivo que se llama .pdf pero no lo es no se manda ni se dibuja.
  await files.getByTestId('crew-files-filter').fill('fake.pdf');
  await items.first().click();
  await expect(files.getByTestId('crew-files-path')).toHaveText('docs/fake.pdf', { timeout: 20_000 });
  await expect(files.getByTestId('crew-files-pdf')).toHaveCount(0);
  await files.getByTestId('crew-files-filter').fill('guide.pdf');
  await items.first().click();
  await expect(pdf).toHaveAttribute('data-pages', '2', { timeout: 20_000 });

  // En el teléfono: el archivo o la lista, sin scroll lateral; Todos los archivos vuelve a la lista.
  await page.setViewportSize({ width: 390, height: 800 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  await expect(files.getByTestId('crew-files-filter')).toBeHidden();
  const back = files.getByTestId('crew-files-back');
  await expect(back).toBeVisible();
  expect((await back.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(40);
  await back.click();
  await expect(files.getByTestId('crew-files-filter')).toBeVisible();
});

test('más agentes: OpenCode y Amp en el formulario, con su pestaña y su nombre', async ({ page }) => {
  await page.goto('/en/app/crew', { waitUntil: 'domcontentloaded' });
  await connect(page.request);
  await page.getByTestId('crew-ws-new').first().click();
  await expect(page.getByTestId('crew-ws-agent').locator('option')).toHaveText(['Claude Code', 'Codex', 'OpenCode', 'Amp', 'Terminal only']);
  await page.keyboard.press('Escape');
  for (const [agent, name] of [['opencode', 'OpenCode'], ['amp', 'Amp']] as const) {
    const id = await createWs(page.request, `${name} ${uid()}`, agent);
    await page.goto(`/en/app/crew?w=${id}`, { waitUntil: 'domcontentloaded' });
    const term = view(page, id).locator('[data-testid="crew-term"][data-kind="agent"]');
    await expect(term).toContainText(name, { timeout: 60_000 });
    await expect(view(page, id).locator('[data-testid="crew-tab"][data-kind="agent"]')).toContainText(name);
  }
  // Un agente que no existe: 400.
  expect((await page.request.post('/api/crew/workspaces', { data: { repo: 'acme/web', agent: 'cursor' } })).status()).toBe(400);
});

test('renombrar, archivar, reabrir y borrar desde el menú de la fila (Esc y clic afuera cierran)', async ({ page }) => {
  await page.goto('/en/app/crew', { waitUntil: 'domcontentloaded' });
  await connect(page.request);
  const id = await createWs(page.request, `Menu ${uid()}`, 'shell');
  await page.goto(`/en/app/crew?w=${id}`, { waitUntil: 'domcontentloaded' });
  const menuBtn = row(page, id).getByTestId('crew-ws-menu');
  await menuBtn.click();
  await expect(page.getByRole('menu')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('menu')).toHaveCount(0);
  await menuBtn.click();
  await page.mouse.click(900, 600);
  await expect(page.getByRole('menu')).toHaveCount(0);

  await menuBtn.click();
  await page.getByRole('menuitem', { name: 'Rename' }).dispatchEvent('click');
  const renamed = `Renamed ${uid()}`;
  await page.getByTestId('crew-ws-rename-input').fill(renamed);
  await page.getByTestId('crew-ws-rename-save').click();
  await expect(row(page, id)).toContainText(renamed);

  await menuBtn.click();
  await page.getByRole('menuitem', { name: 'Archive' }).dispatchEvent('click');
  await expect(page.locator('.cw-archived')).toBeVisible();
  await expect(row(page, id)).toHaveAttribute('data-status', 'archived');
  await page.locator('.cw-archived > summary').click();
  await row(page, id).getByTestId('crew-ws-menu').click();
  // Sin scroll de Playwright (el scroll de afuera cierra el menú, como debe).
  await page.getByRole('menuitem', { name: 'Reopen' }).dispatchEvent('click');
  await expect(row(page, id)).toHaveAttribute('data-status', 'idle');
  await expect(view(page, id)).toBeVisible();

  await row(page, id).getByTestId('crew-ws-menu').click();
  await page.getByRole('menuitem', { name: 'Delete' }).dispatchEvent('click');
  await page.getByRole('alertdialog').getByRole('button', { name: 'Delete' }).click();
  await expect(row(page, id)).toHaveCount(0);
  expect((await page.request.get(`/api/crew/workspaces/${id}`)).status()).toBe(404);
});

test('teléfono: un panel a la vez, cambio de workspace arriba y sin scroll lateral', async ({ browser, baseURL }) => {
  const ctx = await browser.newContext({ baseURL, viewport: PHONE, hasTouch: true, isMobile: true });
  const page = await ctx.newPage();
  await page.goto('/en/app/crew', { waitUntil: 'domcontentloaded' });
  await connect(page.request);
  const a = await createWs(page.request, `Phone A ${uid()}`);
  const b = await createWs(page.request, `Phone B ${uid()}`, 'shell');
  // Un árbol con dos paneles guardado en otro momento (en la compu): en el teléfono se ve uno.
  await page.goto(`/en/app/crew?w=${a}`, { waitUntil: 'domcontentloaded' });
  await page.evaluate((id) => {
    const l = { root: { type: 'split', id: 'sone', dir: 'row', ratio: 0.5, a: { type: 'leaf', id: 'lone', tabs: [{ id: 'aone', kind: 'agent' }], active: 'aone' }, b: { type: 'leaf', id: 'ltwo', tabs: [{ id: 'tone', kind: 'terminal' }], active: 'tone' } }, focus: 'lone' };
    localStorage.setItem(`crew-ide-layout:${id}`, JSON.stringify(l));
  }, a);
  await page.reload({ waitUntil: 'domcontentloaded' });
  const v = view(page, a);
  await expect(v.locator('[data-testid="crew-pane"]:visible')).toHaveCount(1);
  await expect(v.getByTestId('crew-pane-count')).toContainText('1');
  await expect(v.getByTestId('crew-split-right')).toHaveCount(0);
  await v.getByRole('button', { name: 'Next pane' }).click();
  await expect(v.locator('[data-testid="crew-term"][data-kind="terminal"]')).toBeVisible();
  await typeIn(page, v.locator('[data-testid="crew-term"][data-kind="terminal"]'), 'echo phone');
  await expect(v.locator('[data-testid="crew-term"][data-kind="terminal"]')).toContainText('phone');

  const { scroll, inner } = await page.evaluate(() => ({ scroll: document.scrollingElement!.scrollWidth, inner: window.innerWidth }));
  expect(scroll).toBeLessThanOrEqual(inner + 1);

  // El cambio de workspace arriba abre la lista; Esc la cierra.
  await page.getByTestId('crew-ws-switcher').click();
  const sw = page.getByTestId('crew-ws-switcher-dialog');
  await expect(sw).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(sw).toBeHidden();
  await page.getByTestId('crew-ws-switcher').click();
  await sw.locator(`[data-testid="crew-ws-row"][data-ws="${b}"] .cw-ws-main`).click();
  await expect(sw).toBeHidden();
  await expect(view(page, b)).toBeVisible();
  await ctx.close();
});

test('Crew workspaces en los cinco aspectos, claro y oscuro, 1280 y 390', async ({ browser, request, baseURL }) => {
  test.setTimeout(900_000);
  await connect(request);
  const id = await createWs(request, `Looks workspace with a long name to see how it fits ${uid()}`);
  const combos: Array<{ look: (typeof LOOKS)[number]; theme: 'light' | 'dark'; phone: boolean }> = [
    ...LOOKS.map((look) => ({ look, theme: 'light' as const, phone: false })),
    ...LOOKS.map((look) => ({ look, theme: 'dark' as const, phone: false })),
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
      await page.goto(`/en/app/crew?w=${id}`, { waitUntil: 'domcontentloaded' });
      await expect(view(page, id).locator('[data-testid="crew-term"]').first()).toHaveAttribute('data-ready', 'true', { timeout: 30_000 });
      if (!phone) {
        await view(page, id).getByTestId('crew-split-right').click();
        await expect(view(page, id).getByTestId('crew-pane')).toHaveCount(2);
      }
      await expect(view(page, id).locator('[data-testid="crew-term"][data-kind="agent"]')).toContainText('Claude Code');
      await settle(page);
      await expect(page.locator('html')).toHaveAttribute('data-look', look);
      // Los colores de la terminal salen del aspecto (fondo de la terminal = fondo de la página).
      const bg = await page.evaluate(() => {
        const vp = document.querySelector('.cw-term .xterm-screen');
        const ide = document.querySelector('.cw-ide');
        return { term: vp ? getComputedStyle(vp.closest('.cw-term')!).backgroundColor : '', ide: ide ? getComputedStyle(ide).backgroundColor : '' };
      });
      expect(bg.term).toBe(bg.ide);
      await check(page, `crew ide ${look} ${theme} ${phone ? 390 : 1280}`, { tap: phone });
      await page.goto('/en/app/crew?new=1', { waitUntil: 'domcontentloaded' });
      await expect(page.getByTestId('crew-ws-dialog')).toBeVisible();
      await settle(page);
      await check(page, `crew ide ${look} ${theme} ${phone ? 390 : 1280} new dialog`, { tap: phone });
      await ctx.close();
    }
  } finally {
    await request.put('/api/profile/look', { data: { look: 'current' } });
  }
  expect(errors, errors.join('\n')).toEqual([]);
});
