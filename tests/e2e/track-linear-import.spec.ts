import { expect, test, type Page } from '@playwright/test';

/**
 * Mudanza desde Linear de punta a punta en la UI, contra el workspace falso
 * de lib/track-linear-fake.ts (TRACK_LINEAR_FAKE=1 en playwright.config.ts):
 * key equivocada, vista previa, import, issue con todo lo que trae y una
 * segunda corrida un día después que actualiza sin duplicar.
 */

const shot = (name: string) => `${process.env.LINEAR_IMPORT_SHOTS || 'test-results'}/linear-import-${name}.png`;

test.describe.configure({ mode: 'serial', timeout: 240_000 });

// Un import abierto (de una corrida que falló) se retoma al entrar: se cancela antes.
test.beforeEach(async ({ request }) => {
  const res = await request.get('/api/import/jobs?app=track');
  if (!res.ok()) return;
  const { jobs } = (await res.json()) as { jobs: Array<{ id: string; status: string }> };
  for (const j of jobs.filter((x) => ['uploading', 'fetching', 'preview', 'importing'].includes(x.status))) {
    await request.delete(`/api/import/jobs/${j.id}`);
  }
});

async function openImporter(page: Page) {
  await page.goto('/en/app/track/settings?tab=import');
  await expect(page.getByTestId('track-import')).toBeVisible({ timeout: 60_000 });
  await page.getByLabel('Import from').selectOption('linear');
}

async function openTemplates(page: Page, projectId: string) {
  await page.goto(`/en/app/track/team/${projectId}`, { waitUntil: 'networkidle' });
  await page.getByTestId('track-project-settings').click();
  // El panel de ajustes carga aparte: el clic en la pestaña cuenta cuando ya está listo.
  await expect(async () => {
    await page.getByTestId('track-settings-tab-templates').click();
    await expect(page.getByTestId('track-templates')).toBeVisible({ timeout: 3000 });
  }).toPass({ timeout: 45_000 });
}

test('Linear: una key equivocada avisa y no queda a la vista', async ({ page }) => {
  await openImporter(page);
  await page.getByLabel('Linear API key').fill('lin_api_fake_wrong_key');
  await page.getByRole('button', { name: 'Preview' }).click();
  await expect(page.getByTestId('import-read-failed')).toBeVisible({ timeout: 60_000 });
  // La key queda solo en su campo (oculto, para corregirla), nunca como texto en la página.
  await expect(page.getByLabel('Linear API key')).toHaveAttribute('type', 'password');
  await expect(page.getByText('lin_api_fake_wrong_key')).toHaveCount(0);
});

test('Linear: workspace entero con vista previa, import y reimport que actualiza', async ({ page }) => {
  await openImporter(page);
  await page.getByLabel('Linear API key').fill('lin_api_fake');
  await page.getByRole('button', { name: 'Preview' }).click();

  const preview = page.getByTestId('track-import-preview');
  await expect(preview).toBeVisible({ timeout: 90_000 });
  await expect(preview.getByText('From the Linear workspace Acme.')).toBeVisible();
  await expect(preview.getByTestId('track-import-plans').getByText('Mobile app v2')).toBeVisible();
  // Quien no es miembro aparece con el botón para invitarlo.
  await expect(preview.getByText('bo@acme-linear.test')).toBeVisible();
  await expect(preview.getByTestId('track-import-invite')).toBeVisible();
  // La key no vuelve a la página.
  expect(await page.content()).not.toContain('lin_api_fake"');
  await page.screenshot({ path: shot('preview'), fullPage: true });

  const confirm = preview.getByRole('button', { name: /^(Import \d+ issues?|Update \d+ issues?|Bring in new comments and links)$/ });
  await confirm.click();
  const done = page.getByTestId('track-import-done');
  await expect(done).toBeVisible({ timeout: 120_000 });
  await expect(done.getByRole('link', { name: 'Open project Mobile app v2' })).toBeVisible();
  await page.screenshot({ path: shot('done'), fullPage: true });
  const planHref = await done.getByRole('link', { name: 'Open project Mobile app v2' }).getAttribute('href');

  // El issue en Track: proyecto, milestone, links, PR y comentarios en hilo.
  // Por su href: bajo next dev la navegación del lado del cliente puede tardar más que la compilación de la ruta.
  const teamHref = await done.getByRole('link', { name: 'Open Engineering' }).getAttribute('href');
  expect(teamHref).toMatch(/\/app\/track\/team\//);
  await page.goto(teamHref!);
  // El id del team (la URL lleva su clave): el del issue importado.
  const offline = (await (await page.request.get(`/api/track/issues?q=${encodeURIComponent('Offline sync for the mobile app')}&pageSize=50`)).json()) as {
    rows: Array<{ title: string; project_id: string }>;
  };
  const engId = offline.rows.find((r) => r.title.startsWith('Offline sync for the mobile app'))?.project_id ?? '';
  expect(engId).toBeTruthy();
  await page.getByText(/^Offline sync for the mobile app/).first().click();
  await expect(page).toHaveURL(/\/app\/track\/issue\//, { timeout: 60_000 });
  await expect(page.getByText('Conflict handling').first()).toBeVisible({ timeout: 60_000 });
  await expect(page.getByText('Mobile app v2').first()).toBeVisible();
  await expect(page.getByText('Can we keep the queue under 5 MB?')).toBeVisible();
  await expect(page.getByTestId('track-issue-links').getByText(/Spec/)).toBeVisible();

  // Las plantillas de issue de Linear quedan en el team con sus sub-issues (la de project no se trae).
  await openTemplates(page, engId);
  const bug = page.getByTestId('track-template').filter({ hasText: 'Bug report' });
  await expect(bug.getByTestId('track-template-sub-count')).toBeVisible();
  await expect(page.getByTestId('track-template').filter({ hasText: 'Launch project' })).toHaveCount(0);
  await page.screenshot({ path: shot('templates') });
  const templates = async () =>
    ((await (await page.request.get(`/api/track/projects/${engId}/templates`)).json()) as { rows: Array<{ name: string; sub_issues: string }> }).rows;
  const subTitles = (rows: Array<{ name: string; sub_issues: string }>, name: string) =>
    (JSON.parse(rows.find((r) => r.name === name)?.sub_issues ?? '[]') as Array<{ title: string }>).map((s) => s.title);
  expect(subTitles(await templates(), 'Bug report')).toEqual(['Reproduce the bug', 'Add a regression test']);

  // La dependencia entre projects de Linear: Mobile app v2 bloquea a Billing revamp (una sola, aunque Linear tenga dos entre ellos).
  await page.goto(planHref!);
  const deps = page.getByTestId('tp-dependencies');
  await expect(deps.getByTestId('tp-deps-blocking').getByTestId('tp-dep')).toHaveCount(1, { timeout: 60_000 });
  await expect(deps.getByTestId('tp-deps-blocked_by')).toHaveCount(0);

  // Un día después en Linear: reimportar actualiza lo que cambió y suma lo nuevo.
  await openImporter(page);
  await page.getByLabel('Linear API key').fill('lin_api_fake_v2');
  await page.getByRole('button', { name: 'Preview' }).click();
  const again = page.getByTestId('track-import-preview');
  await expect(again).toBeVisible({ timeout: 90_000 });
  // En un reintento la v2 ya está importada: entonces no hay nada que actualizar.
  await expect(again.getByTestId('track-import-already')).toContainText(/imported before/);
  await again.getByRole('button', { name: /^(Import \d+ issues?|Update \d+ issues?|Bring in new comments and links)$/ }).click();
  const done2 = page.getByTestId('track-import-done');
  await expect(done2).toBeVisible({ timeout: 120_000 });

  // Sin duplicados: el issue renombrado está una sola vez y el nuevo de la v2 también.
  const found = async (q: string) =>
    ((await (await page.request.get(`/api/track/issues?q=${encodeURIComponent(q)}&pageSize=50`)).json()) as { rows: Array<{ title: string }> }).rows.filter(
      (r) => r.title === q,
    ).length;
  expect(await found('Offline sync for the mobile app (v2)')).toBe(1);
  expect(await found('Offline sync for the mobile app')).toBe(0);
  expect(await found('Retry failed uploads')).toBe(1);
  // La plantilla "Feature" sumó un sub-issue en Linear: se actualiza la misma, sin duplicarla.
  const after = await templates();
  expect(after.filter((r) => r.name === 'Feature')).toHaveLength(1);
  expect(subTitles(after, 'Feature')).toEqual(['Design review', 'Write the docs']);

  // Las vistas guardadas de Linear: la compartida del workspace aparece en Issues con sus dos condiciones (prioridad o project).
  await page.goto('/en/app/track/issues');
  await page.getByTestId('track-saved-views').click();
  await page.getByTestId('track-saved-view').filter({ hasText: 'Urgent or mobile' }).first().getByRole('button').first().click();
  await expect(page.getByTestId('track-filter-chip')).toHaveCount(2);
});
