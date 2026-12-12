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
