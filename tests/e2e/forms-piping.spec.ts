import { e2eDb } from './helpers/db';
import { expect, test } from '@playwright/test';

/** Piping: una respuesta todavía vacía no deja restos ("help, ?") en el título que la cita. */

const uid = () => Math.random().toString(36).slice(2, 8);

test('Forms: una respuesta todavía vacía no deja "help, ?" en el título que la cita', async ({ page, request }) => {
  const { form } = (await (await request.post('/api/forms', { data: { name: `Pipe ${uid()}`, template: 'contact' } })).json()) as {
    form: { id: string; slug: string; definition: { questions: Array<{ id: string; ref?: string; title: string }> } };
  };
  const cited = form.definition.questions.find((q) => /\{\{\s*name\s*\}\}/.test(q.title));
  const nameQ = form.definition.questions.find((q) => q.ref === 'name');
  expect(cited && nameQ).toBeTruthy();
  expect((await request.patch(`/api/forms/${form.id}`, { data: { status: 'published', settings: { mode: 'classic' } } })).ok()).toBe(true);

  await page.goto(`/en/f/${form.slug}`, { waitUntil: 'networkidle' });
  const title = page.locator(`[data-q="${cited!.id}"]`).getByRole('heading');
  await expect(title).toBeVisible();
  await expect(title).not.toHaveText(/[,\s][?!.]/);
  await page.locator(`[data-q="${nameQ!.id}"]`).getByRole('textbox').fill('Ana Zed');
  await expect(title).toContainText('Ana Zed');
});

test('Forms: los resultados no muestran la plantilla {{name}} y el detalle la llena con la respuesta', async ({ page, request }) => {
  const { form } = (await (await request.post('/api/forms', { data: { name: `Pipe results ${uid()}`, template: 'contact' } })).json()) as {
    form: { id: string; definition: { questions: Array<{ id: string; ref?: string; title: string }>; endings: Array<{ id: string }> } };
  };
  const cited = form.definition.questions.find((q) => /\{\{\s*name\s*\}\}/.test(q.title))!;
  const nameQ = form.definition.questions.find((q) => q.ref === 'name')!;
  const who = `Ana ${uid()}`;
  const rid = `fr_${uid()}`;
  const at = new Date().toISOString();
  const db = e2eDb();
  try {
    const ws = String((await db.execute({ sql: 'SELECT workspace_id FROM forms_forms WHERE id = ?', args: [form.id] })).rows[0].workspace_id);
    await db.execute({
      sql: `INSERT INTO forms_responses (id, form_id, workspace_id, status, answers, hidden, vars, ending_id, created_at, updated_at, submitted_at)
            VALUES (?, ?, ?, 'completed', ?, '{}', '{}', ?, ?, ?, ?)`,
      args: [rid, form.id, ws, JSON.stringify({ [nameQ.id]: who, [cited.id]: 'Billing' }), form.definition.endings[0].id, at, at, at],
    });
  } finally {
    db.close();
  }

  await page.goto(`/en/app/forms/${form.id}/responses`, { waitUntil: 'networkidle' });
  const table = page.locator('.fm-responses');
  await expect(table.getByRole('row').filter({ hasText: who })).toBeVisible();
  await expect(table.locator('thead')).not.toContainText('{{');
  await expect(page.locator(`option[value="${cited.id}"]`)).not.toHaveText(/\{\{/);

  await page.goto(`/en/app/forms/${form.id}/summary`, { waitUntil: 'networkidle' });
  await expect(page.getByRole('main')).toContainText('Billing');
  await expect(page.getByRole('main')).not.toContainText('{{');

  await page.goto(`/en/app/forms/${form.id}/responses/${rid}`, { waitUntil: 'networkidle' });
  await expect(page.locator('.fm-answers')).toContainText(who);
  await expect(page.locator('.fm-answers dt').filter({ hasText: who })).toHaveCount(1);
  await expect(page.getByRole('main')).not.toContainText('{{');
});
