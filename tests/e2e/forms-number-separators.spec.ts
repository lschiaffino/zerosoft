import { e2eDb } from './helpers/db';
import { expect, test } from '@playwright/test';

/**
 * Forms: una pregunta de número en un formulario en español lee "1.500" como
 * mil quinientos (antes se guardaba 1,5) y un monto con miles y decimales que
 * pasa el máximo muestra el error en vez de guardarse.
 */

const uid = () => Math.random().toString(36).slice(2, 8);

async function sql(statement: string, args: Array<string | number | null> = []) {
  const db = e2eDb();
  try {
    return (await db.execute({ sql: statement, args })).rows as unknown as Array<Record<string, unknown>>;
  } finally {
    db.close();
  }
}

test('Forms: "1.500" en un formulario en español se guarda como 1500', async ({ page, request }) => {
  const created = (await (await request.post('/api/forms', { data: { name: `Número ${uid()}` } })).json()) as { form: { id: string; slug: string; definition: Record<string, unknown> } };
  const { id, slug } = created.form;
  const definition = {
    ...created.form.definition,
    lang: 'es',
    questions: [{ id: 'q_budget', ref: 'budget', type: 'number', title: 'Presupuesto', description: '', required: true, max: 100000 }],
  };
  const res = await request.patch(`/api/forms/${id}`, { data: { status: 'published', definition, settings: { mode: 'classic' } } });
  expect(res.ok(), await res.text()).toBe(true);

  await page.goto(`/es/f/${slug}`, { waitUntil: 'networkidle' });
  const box = page.locator('main').getByRole('textbox');
  const submit = page.locator('main button[type=submit]');

  // Pasa el máximo: no se guarda nada.
  await box.fill('150.000,50');
  await submit.click();
  await expect(page.locator('[data-q="q_budget"]').getByRole('alert')).toBeVisible();
  expect(await sql("SELECT id FROM forms_responses WHERE form_id = ? AND status = 'completed'", [id])).toHaveLength(0);

  await box.fill('1.500');
  await submit.click();
  await expect.poll(async () => (await sql("SELECT answers FROM forms_responses WHERE form_id = ? AND status = 'completed'", [id])).length).toBe(1);
  const [row] = await sql("SELECT answers FROM forms_responses WHERE form_id = ? AND status = 'completed'", [id]);
  expect(JSON.parse(String(row.answers))).toEqual({ q_budget: 1500 });
});
