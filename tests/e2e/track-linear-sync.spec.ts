import { e2eDb } from './helpers/db';
import { expect, test, type APIRequestContext, type Page } from '@playwright/test';

/**
 * Track ↔ Linear en vivo contra el workspace falso de lib/track-linear-fake.ts
 * (TRACK_LINEAR_FAKE=1 en playwright.config.ts): conectar con una API key,
 * elegir un team, el import inicial y una edición de ida y vuelta (Track →
 * Linear, y Linear → Track por el webhook firmado que manda el fake).
 *
 * Corre como otra persona (cookie zs_e2e_as, solo en CI) para no cruzarse con
 * el import de tests/e2e/track-linear-import.spec.ts.
 */

test.describe.configure({ mode: 'serial', timeout: 420_000 });

const TOKEN = 'lin_api_fake_sync';
const WHO = 'linear-sync@e2e.zerosoft.test';

test.beforeEach(async ({ context, baseURL }) => {
  await context.addCookies([{ name: 'zs_e2e_as', value: WHO, url: baseURL! }]);
  // El primer pedido crea la persona; después se salta el onboarding de la primera vez.
  await context.request.get('/api/track/integrations/linear');
  const db = e2eDb();
  try {
    await db.execute({ sql: "UPDATE users SET onboarded_at = COALESCE(onboarded_at, datetime('now')) WHERE email = ?", args: [WHO] });
  } finally {
    db.close();
  }
});

async function linear<T>(request: APIRequestContext, query: string, variables: Record<string, unknown> = {}): Promise<T> {
  const res = await request.post('/api/track/integrations/linear/fake', { data: { token: TOKEN, query, variables } });
  expect(res.ok(), await res.text()).toBeTruthy();
  return ((await res.json()) as { data: T }).data;
}

async function findIssue(request: APIRequestContext, title: string) {
  const res = await request.get(`/api/track/issues?q=${encodeURIComponent(title)}&pageSize=50`);
  const rows = ((await res.json()) as { rows: Array<{ id: string; title: string; identifier: string }> }).rows;
  // En un reintento el título ya puede tener el sufijo de la edición anterior.
  return rows.find((r) => r.title === title) ?? rows.find((r) => r.title.startsWith(`${title} (edited`)) ?? null;
}

async function openIntegrations(page: Page) {
  await page.goto('/en/app/track/settings?tab=integrations');
  await expect(page.getByTestId('track-integrations-settings')).toBeVisible({ timeout: 60_000 });
}

test('Linear: una key equivocada avisa y no queda a la vista', async ({ page }) => {
  const request = page.request;
  await request.delete('/api/track/integrations/linear');
  await openIntegrations(page);
  const section = page.getByTestId('track-linear-connect');
  await section.getByLabel('Linear API key').fill('lin_api_fake_wrong_key');
  await section.getByRole('button', { name: 'Connect with API key' }).click();
  await expect(page.getByTestId('track-linear-note')).toContainText('Linear rejected the key', { timeout: 30_000 });
  await expect(section.getByLabel('Linear API key')).toHaveAttribute('type', 'password');
});

test('Linear: conectar con API key, importar un team y editar de ida y vuelta', async ({ page }) => {
  const request = page.request;
  await openIntegrations(page);
  await page.getByTestId('track-linear-connect').getByLabel('Linear API key').fill(TOKEN);
  await page.getByRole('button', { name: 'Connect with API key' }).click();

  const settings = page.getByTestId('track-linear-settings');
  await expect(settings).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText('Connected to Acme as Demo User.')).toBeVisible();
  // La key no vuelve a la página.
  expect(await page.content()).not.toContain(TOKEN);

  const teams = page.getByTestId('track-linear-teams');
  await expect(teams.getByText('Engineering')).toBeVisible({ timeout: 30_000 });
  await expect(teams.getByText('Design')).toBeVisible();
  await teams.getByRole('checkbox', { name: /Engineering/ }).check();
  await expect(page.getByLabel('Direction')).toHaveValue('two_way');
  await page.getByTestId('track-linear-start').click();

  await expect(page.getByTestId('track-linear-status')).toHaveText('Sync on (Two-way).', { timeout: 150_000 });
  await expect(page.getByTestId('track-linear-meta')).toContainText('changes in Linear arrive in seconds');

  // Solo el team elegido: Engineering entra, Design no.
  await expect.poll(async () => (await findIssue(request, 'Resolve conflicts on reconnect'))?.identifier ?? null, { timeout: 30_000 }).toBe('ENG-3');
  expect(await findIssue(request, 'Offline state illustrations')).toBeNull();

  // Track → Linear.
  const eng3 = (await findIssue(request, 'Resolve conflicts on reconnect'))!;
  const patched = await request.patch(`/api/track/issues/${eng3.id}`, { data: { title: 'Resolve conflicts on reconnect (edited in Track)', priority: 'urgent' } });
  expect(patched.ok()).toBeTruthy();
  await expect
    .poll(async () => (await linear<{ issue: { title: string; priority: number } }>(request, 'query { issue(id: "i-3") { title priority } }')).issue, { timeout: 30_000 })
    .toEqual({ title: 'Resolve conflicts on reconnect (edited in Track)', priority: 1 });

  // Linear → Track: el fake manda el webhook firmado a /api/integrations/linear/webhook.
  await linear(request, 'mutation M($id: String!, $input: IssueUpdateInput!) { issueUpdate(id: $id, input: $input) { success } }', {
    id: 'i-4',
    input: { title: 'Crash when opening a deleted issue (edited in Linear)' },
  });
  await expect.poll(async () => (await findIssue(request, 'Crash when opening a deleted issue (edited in Linear)'))?.identifier ?? null, { timeout: 30_000 }).toBe('ENG-4');
  // Lo que mandamos no vuelve: Linear sigue con el título de Track.
  expect((await linear<{ issue: { title: string } }>(request, 'query { issue(id: "i-3") { title } }')).issue.title).toBe('Resolve conflicts on reconnect (edited in Track)');

  // Cycles: mover el issue a otro cycle que vino de Linear lo mueve allá.
  const cycle43 = await (async () => {
    const db = e2eDb();
    try {
      const project = (await db.execute({ sql: 'SELECT project_id FROM track_issues WHERE id = ?', args: [eng3.id] })).rows[0]?.project_id as string;
      const row = (await db.execute({ sql: "SELECT local_id FROM import_external_ids WHERE source = 'linear' AND kind = 'cycle' AND external_id = ?", args: [`${project}:Engineering:43`] })).rows[0];
      return (row?.local_id as string | undefined) ?? null;
    } finally {
      db.close();
    }
  })();
  expect(cycle43).toBeTruthy();
  expect((await request.patch(`/api/track/issues/${eng3.id}`, { data: { cycleId: cycle43 } })).ok()).toBeTruthy();
  await expect.poll(async () => (await linear<{ issue: { cycle: { id: string } | null } }>(request, 'query { issue(id: "i-3") { cycle { id } } }')).issue.cycle?.id ?? null, { timeout: 30_000 }).toBe('c-43');

  // Comentarios: uno escrito en Track sale, y editarlo lo edita en Linear.
  // (Un texto propio de esta corrida: en un reintento el fake ya tiene los de la anterior.)
  const run = crypto.randomUUID().slice(0, 8);
  const bodiesInLinear = async () =>
    (await linear<{ comments: { nodes: Array<{ body: string; issue: { id: string } }> } }>(request, 'query { comments(first: 100) { nodes { body issue { id } } } }')).comments.nodes
      .filter((c) => c.issue.id === 'i-3' && c.body.includes(run))
      .map((c) => c.body);
  const posted = await request.post(`/api/track/issues/${eng3.id}/comments`, { data: { body: `Written in Track ${run}` } });
  expect(posted.ok(), await posted.text()).toBeTruthy();
  const commentId = ((await posted.json()) as { id: string }).id;
  await expect.poll(bodiesInLinear, { timeout: 30_000 }).toEqual([`Written in Track ${run}`]);
  expect((await request.patch(`/api/track/issues/${eng3.id}/comments/${commentId}`, { data: { body: `Edited in Track ${run}` } })).ok()).toBeTruthy();
  await expect.poll(bodiesInLinear, { timeout: 30_000 }).toEqual([`Edited in Track ${run}`]);

  // Relaciones: una creada en Track sale; una creada en Linear entra, y quitarla allá la quita acá.
  const eng4 = (await findIssue(request, 'Crash when opening a deleted issue (edited in Linear)'))!;
  const linearRelations = async (id: string) =>
    (await linear<{ issue: { relations: { nodes: Array<{ id: string; type: string; relatedIssue: { id: string } }> } } }>(
      request,
      `query { issue(id: "${id}") { relations(first: 100) { nodes { id type relatedIssue { id } } } } }`,
    )).issue.relations.nodes;
  const blocks = await request.post(`/api/track/issues/${eng3.id}/relations`, { data: { relatedIssueId: eng4.id, type: 'blocks' } });
  // (409 en un reintento: ya estaba.)
  expect([200, 409], await blocks.text()).toContain(blocks.status());
  await expect.poll(async () => (await linearRelations('i-3')).filter((r) => r.relatedIssue.id === 'i-4').map((r) => r.type), { timeout: 30_000 }).toEqual(['blocks']);
  const trackRelations = async () => ((await (await request.get(`/api/track/issues/${eng4.id}/relations`)).json()) as { rows: Array<{ identifier: string; type: string }> }).rows;
  const fromLinear = `r-e2e-${run}`;
  await linear(request, 'mutation R($input: IssueRelationCreateInput!) { issueRelationCreate(input: $input) { success } }', {
    input: { id: fromLinear, issueId: 'i-1', relatedIssueId: 'i-4', type: 'related' },
  });
  await expect.poll(async () => (await trackRelations()).some((r) => r.identifier === 'ENG-1' && r.type === 'related'), { timeout: 30_000 }).toBe(true);
  await linear(request, 'mutation D($id: String!) { issueRelationDelete(id: $id) { success } }', { id: fromLinear });
  await expect.poll(async () => (await trackRelations()).some((r) => r.identifier === 'ENG-1'), { timeout: 30_000 }).toBe(false);

  // Links: uno agregado en el issue sale como attachment de Linear, y quitarlo lo quita allá;
  // uno agregado en Linear entra, y quitarlo allá lo quita acá.
  const eng1 = (await findIssue(request, 'Offline sync for the mobile app'))!;
  const linearLinks = async (id: string) =>
    (await linear<{ attachments: { nodes: Array<{ id: string; url: string; issue: { id: string } }> } }>(request, 'query { attachments(first: 250) { nodes { id url issue { id } } } }')).attachments.nodes
      .filter((a) => a.issue.id === id)
      .map((a) => a.url);
  const trackLinks = async () =>
    ((await (await request.get(`/api/track/issues/${eng1.id}/links`)).json()) as { refs: Array<{ url: string | null }> }).refs.map((r) => r.url);
  const mine = `https://example.org/track-${run}`;
  await page.goto(`/en/app/track/issues/${eng1.id}`);
  const linksPanel = page.getByTestId('track-issue-links');
  await expect(linksPanel).toBeVisible({ timeout: 60_000 });
  await linksPanel.getByTestId('track-issue-link-add').click();
  await linksPanel.getByTestId('track-issue-link-url').fill(mine);
  await linksPanel.getByTestId('track-issue-link-url').press('Enter');
  const myRow = linksPanel.getByTestId('track-issue-link').filter({ has: page.locator(`a[href="${mine}"]`) });
  await expect(myRow).toHaveCount(1);
  await expect.poll(async () => (await linearLinks('i-1')).includes(mine), { timeout: 30_000 }).toBe(true);
  await myRow.getByRole('button').click();
  await expect(myRow).toHaveCount(0);
  await expect.poll(async () => (await linearLinks('i-1')).includes(mine), { timeout: 30_000 }).toBe(false);

  const theirs = `https://example.org/linear-${run}`;
  await linear(request, 'mutation A($input: AttachmentCreateInput!) { attachmentCreate(input: $input) { success } }', {
    input: { id: `at-e2e-${run}`, issueId: 'i-1', url: theirs, title: 'From Linear' },
  });
  await expect.poll(async () => (await trackLinks()).includes(theirs), { timeout: 30_000 }).toBe(true);
  await linear(request, 'mutation D($id: String!) { attachmentDelete(id: $id) { success } }', { id: `at-e2e-${run}` });
  await expect.poll(async () => (await trackLinks()).includes(theirs), { timeout: 30_000 }).toBe(false);

  // El registro muestra los dos sentidos.
  await openIntegrations(page);
  const log = page.getByTestId('track-linear-log');
  await expect(log).toContainText('ENG-3', { timeout: 30_000 });
  await expect(log).toContainText('ENG-4');

  // Pausar y reanudar.
  await page.getByTestId('track-linear-pause').click();
  await expect(page.getByTestId('track-linear-status')).toHaveText('Paused. Changes wait until you resume.');
  await page.getByTestId('track-linear-pause').click();
  await expect(page.getByTestId('track-linear-status')).toHaveText('Sync on (Two-way).');

  // Borrados: prendidos por defecto. Borrar en Track manda el issue a la papelera de Linear...
  const deletes = page.getByTestId('track-linear-deletes');
  await expect(deletes).toBeChecked();
  // (En un reintento ya pueden estar borrados: se mira el resultado igual.)
  const eng9 = await findIssue(request, 'Drop the legacy sync endpoint');
  if (eng9) expect((await request.delete(`/api/track/issues/${eng9.id}`)).ok()).toBeTruthy();
  await expect.poll(async () => (await linear<{ issue: { trashed: boolean | null } }>(request, 'query { issue(id: "i-9") { trashed } }')).issue.trashed, { timeout: 30_000 }).toBe(true);
  // ...y uno que va a la papelera de Linear se borra en Track.
  if (await findIssue(request, 'Invoice PDF layout')) await linear(request, 'mutation D($id: String!) { issueDelete(id: $id) { success } }', { id: 'i-7' });
  await expect.poll(async () => await findIssue(request, 'Invoice PDF layout'), { timeout: 30_000 }).toBeNull();

  // Apagarlos queda guardado.
  const saved = page.waitForResponse((r) => r.url().endsWith('/api/track/integrations/linear') && r.request().method() === 'PATCH');
  await deletes.uncheck();
  await expect(deletes).not.toBeChecked();
  expect((await saved).ok()).toBeTruthy();
  await page.reload();
  await expect(page.getByTestId('track-linear-deletes')).not.toBeChecked({ timeout: 30_000 });
  await page.getByTestId('track-linear-deletes').check();
  await expect(page.getByTestId('track-linear-deletes')).toBeChecked();
});

test('Linear: se ve bien a 390 px y desconectar deja lo importado', async ({ page }) => {
  const request = page.request;
  await page.setViewportSize({ width: 390, height: 844 });
  await openIntegrations(page);
  await expect(page.getByTestId('track-linear-settings')).toBeVisible({ timeout: 30_000 });
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(1);
  page.once('dialog', (d) => void d.accept());
  await page.getByTestId('track-linear-disconnect').click();
  await expect(page.getByTestId('track-linear-connect')).toBeVisible({ timeout: 30_000 });
  expect(await findIssue(request, 'Crash when opening a deleted issue (edited in Linear)')).not.toBeNull();
});
