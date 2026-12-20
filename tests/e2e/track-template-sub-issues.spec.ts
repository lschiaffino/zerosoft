import { expect, test, type APIResponse, type Page } from '@playwright/test';

/** Track: plantillas de issue con sub-issues (como en Linear). */

const uid = () => Math.random().toString(36).slice(2, 8);
const shot = (name: string) => `${process.env.TPL_SUB_SHOTS || 'test-results'}/tpl-subs-${name}.png`;

async function ok<T = Record<string, unknown>>(res: Promise<APIResponse>): Promise<T> {
  const r = await res;
  expect(r.ok(), `${r.url()} → ${r.status()} ${await r.text().catch(() => '')}`).toBe(true);
  return (await r.json().catch(() => ({}))) as T;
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

async function noSideScroll(page: Page) {
  const { scroll, inner } = await page.evaluate(() => ({ scroll: document.scrollingElement!.scrollWidth, inner: window.innerWidth }));
  expect(scroll).toBeLessThanOrEqual(inner + 1);
}

test('ajustes: agregar, ordenar y quitar sub-issues de una plantilla', async ({ page, request }) => {
  await page.setViewportSize({ width: 1280, height: 860 });
  const project = await ok<{ id: string }>(request.post('/api/track/projects', { data: { name: `Subs ${uid()}` } }));
  await openTemplates(page, project.id);

  await page.getByTestId('track-new-template').first().click();
  const form = page.getByTestId('track-template-form');
  await form.getByLabel('Template name').fill('Feature');
  await form.getByTestId('track-template-add-sub').click();
  const titles = form.getByTestId('track-template-sub-title');
  await expect(titles.first()).toBeFocused();
  await titles.first().fill('Design');
  // Enter en el último agrega otro y le pasa el foco.
  await titles.first().press('Enter');
  await expect(titles).toHaveCount(2);
  await expect(titles.nth(1)).toBeFocused();
  await titles.nth(1).fill('Build');
  await form.getByTestId('track-template-sub-priority').first().selectOption('high');
  await titles.nth(1).press('Enter');
  await titles.nth(2).fill('Drop me');
  await form.getByTestId('track-template-sub-remove').nth(2).click();
  await expect(titles).toHaveCount(2);
  await page.screenshot({ path: shot('editor-1280') });
  await form.getByRole('button', { name: 'Create template' }).click();

  const row = page.getByTestId('track-template').filter({ hasText: 'Feature' });
  await expect(row.getByTestId('track-template-sub-count')).toBeVisible();
  const rows = await ok<{ rows: Array<{ name: string; sub_issues: string }> }>(request.get(`/api/track/projects/${project.id}/templates`));
  expect(JSON.parse(rows.rows.find((r) => r.name === 'Feature')!.sub_issues)).toEqual([{ title: 'Design', priority: 'high' }, { title: 'Build' }]);

  // Editar: Esc cierra el formulario sin guardar.
  await row.getByRole('button', { name: 'Edit' }).click();
  await expect(form.getByTestId('track-template-sub')).toHaveCount(2);
  await form.getByTestId('track-template-sub-title').first().press('Escape');
  await expect(form).toHaveCount(0);
});

test('alta rápida: la plantilla muestra sus sub-issues y los crea debajo del issue', async ({ page, request }) => {
  await page.setViewportSize({ width: 1280, height: 860 });
  const project = await ok<{ id: string }>(request.post('/api/track/projects', { data: { name: `Subs QC ${uid()}` } }));
  await ok(
    request.post(`/api/track/projects/${project.id}/templates`, {
      data: { name: 'Feature', isDefault: true, subIssues: [{ title: 'Design', priority: 'high' }, { title: 'Build', estimate: 2 }] },
    }),
  );

  await page.goto(`/en/app/track/team/${project.id}`, { waitUntil: 'networkidle' });
  const dialog = page.getByRole('dialog', { name: /New issue/ });
  await expect(async () => {
    await page.locator('body').click({ position: { x: 5, y: 5 } });
    await page.keyboard.press('c');
    await expect(dialog).toBeVisible({ timeout: 1500 });
  }).toPass({ timeout: 15_000 });

  await expect(dialog.getByTestId('track-qc-template-sub')).toHaveCount(2);
  await expect(dialog.getByTestId('track-qc-template')).toBeVisible();
  const title = `Checkout ${uid()}`;
  await dialog.locator('.track-qc-title').fill(title);
  await page.screenshot({ path: shot('quick-create-1280') });
  const created = page.waitForResponse((r) => r.url().endsWith(`/api/track/projects/${project.id}/issues`) && r.request().method() === 'POST');
  await dialog.locator('.track-qc-title').press('Meta+Enter');
  const parent = (await (await created).json()) as { id: string };
  expect(parent.id).toBeTruthy();

  const list = await ok<{ rows: Array<{ title: string; parent_id: string | null; priority: string; estimate: number | null }> }>(
    request.get(`/api/track/projects/${project.id}/issues?pageSize=50`),
  );
  const subs = list.rows.filter((r) => r.parent_id === parent.id);
  expect(subs.map((s) => [s.title, s.priority, s.estimate]).sort()).toEqual([
    ['Build', 'none', 2],
    ['Design', 'high', null],
  ]);
});

test('oscuro a 390px: editor de sub-issues y alta rápida sin scroll lateral', async ({ page, request }) => {
  const project = await ok<{ id: string }>(request.post('/api/track/projects', { data: { name: `Subs M ${uid()}` } }));
  await ok(
    request.post(`/api/track/projects/${project.id}/templates`, {
      data: {
        name: 'Release checklist',
        isDefault: true,
        subIssues: [
          { title: 'Write the release notes for every customer-facing change in this version and send them for review' },
          { title: 'QA', priority: 'urgent' },
        ],
      },
    }),
  );
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/en/app/track');
  await page.context().addCookies([{ name: 'zs_theme', value: 'dark', url: page.url() }]);
  await openTemplates(page, project.id);
  await page.getByTestId('track-template').first().getByRole('button', { name: 'Edit' }).click();
  await expect(page.getByTestId('track-template-sub')).toHaveCount(2);
  await page.getByTestId('track-template-subs').scrollIntoViewIfNeeded();
  await page.screenshot({ path: shot('editor-390-dark') });
  await noSideScroll(page);

  await page.goto(`/en/app/track/team/${project.id}`, { waitUntil: 'networkidle' });
  const dialog = page.getByRole('dialog', { name: /New issue/ });
  await expect(async () => {
    await page.locator('body').click({ position: { x: 5, y: 5 } });
    await page.keyboard.press('c');
    await expect(dialog).toBeVisible({ timeout: 1500 });
  }).toPass({ timeout: 15_000 });
  await expect(dialog.getByTestId('track-qc-template-sub')).toHaveCount(2);
  await page.screenshot({ path: shot('quick-create-390-dark') });
  await noSideScroll(page);
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
});
