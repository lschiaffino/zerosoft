import { expect, test } from '@playwright/test';

/**
 * Opciones fijas con orden aleatorio: en el editor se marca "Dejar al final" en una opción de una
 * pregunta con las opciones mezcladas, se guarda, y en /f/<slug> esa opción queda siempre última
 * mientras el resto cambia de lugar entre visitas.
 */

const uid = () => Math.random().toString(36).slice(2, 8);

type Def = { questions: Array<Record<string, unknown>> } & Record<string, unknown>;

test('Forms: una opción marcada "Dejar al final" queda última aunque las opciones se mezclen', async ({ page, request }) => {
  test.setTimeout(180_000);
  const created = (await (await request.post('/api/forms', { data: { name: `Pinned ${uid()}` } })).json()) as { form: { id: string; slug: string; definition: Def } };
  const { id, slug } = created.form;
  const choices = ['other', 'a', 'b', 'c', 'd', 'e', 'f'].map((c) => ({ id: `c_${c}`, label: `Option ${c.toUpperCase()}` }));
  const title = `Pick one ${uid()}`;
  const definition: Def = {
    ...created.form.definition,
    questions: [{ id: 'q_pick', ref: 'pick', type: 'choice', title, description: '', required: false, randomize: true, choices }],
  };
  expect((await request.patch(`/api/forms/${id}`, { data: { definition, settings: { mode: 'classic' } } })).ok()).toBe(true);

  // Editor: "Dejar al final" aparece porque la pregunta mezcla sus opciones. Se marca la primera, así
  // el orden sin mezclar (el del primer render) no la deja al final por casualidad.
  await page.goto(`/en/app/forms/${id}`, { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: title }).click();
  await expect(page.getByTestId('fm-q-randomize')).toBeChecked();
  const pin = page.getByTestId('fm-choice-pinned-0');
  await expect(pin).not.toBeChecked();
  await pin.check();
  await expect(page.getByTestId('fm-dirty')).toBeVisible();
  const saved = page.waitForResponse((r) => r.url().endsWith(`/api/forms/${id}`) && r.request().method() === 'PATCH' && r.ok());
  await page.getByRole('button', { name: 'Publish' }).click();
  await saved;
  await expect(page.getByTestId('fm-dirty')).toBeHidden();

  const { form } = (await (await request.get(`/api/forms/${id}`)).json()) as { form: { status: string; definition: Def } };
  expect(form.status).toBe('published');
  const stored = (form.definition.questions[0].choices as Array<{ id: string; pinned?: boolean }>).find((c) => c.id === 'c_other');
  expect(stored?.pinned).toBe(true);

  // Quien responde: la fija siempre al final; las demás cambian de orden entre visitas.
  const orders = new Set<string>();
  for (let i = 0; i < 6; i++) {
    await page.goto(`/en/f/${slug}`, { waitUntil: 'networkidle' });
    const radios = page.locator('[data-q="q_pick"]').getByRole('radio');
    await expect(radios).toHaveCount(7);
    const read = () => radios.evaluateAll((els) => els.map((e) => (e as HTMLInputElement).value));
    // La mezcla se hace después de montar: se espera a que la fija pase al final.
    await expect.poll(async () => (await read()).at(-1)).toBe('c_other');
    const values = await read();
    expect([...values].sort()).toEqual(choices.map((c) => c.id).sort());
    orders.add(values.join());
  }
  expect(orders.size).toBeGreaterThan(1);
});
