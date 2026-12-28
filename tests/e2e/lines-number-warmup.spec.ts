import { e2eDb } from './helpers/db';
import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { openLine } from './helpers/lines-numbers';

/**
 * Lines › calentamiento de un número recién vinculado: en Números, una línea
 * conectada hace menos de dos semanas dice cuántos mensajes masivos por día se
 * sugieren; en un envío masivo nuevo desde esa línea, pasar el tope muestra un
 * aviso (sin frenar el envío) que se va al bajar los destinatarios. Una línea
 * vieja no muestra nada. A 1280 y 390 px, sin scroll lateral. Datos inventados.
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

async function fakeLine(request: APIRequestContext, name: string): Promise<string> {
  const created = await request.post('/api/groups/numbers', { data: { provider: 'fake', name } });
  expect(created.ok()).toBe(true);
  const { id } = (await created.json()) as { id: string };
  await request.post(`/api/groups/numbers/${id}/connect`, { data: { action: 'connect' } });
  await expect
    .poll(async () => ((await (await request.get(`/api/groups/numbers/${id}/connect`)).json()) as { status: string }).status, { timeout: 30_000 })
    .toBe('connected');
  return id;
}

/** `n` chats 1:1 inventados de la línea, recientes para que entren en la lista del envío. */
async function seedChats(numberId: string, n: number): Promise<string[]> {
  const ids: string[] = [];
  for (let i = 0; i < n; i++) {
    const id = `wu-${uid()}${i}`;
    await sql("INSERT INTO groups_chats (id, user_id, number_id, provider_chat_id, kind, name, last_message_at) VALUES (?, 'demo', ?, ?, 'dm', ?, datetime('now'))", [
      id,
      numberId,
      `5491100${uid()}${i}@c.us`,
      `Warm ${uid()}`,
    ]);
    ids.push(id);
  }
  return ids;
}

const overflow = (p: Page) => p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
const lineRow = (p: Page, id: string) => p.locator(`tbody[data-number-id="${id}"]`);

test('línea nueva: nota en Números y aviso en el envío masivo cuando pasa el tope sugerido', async ({ page, request }) => {
  test.setTimeout(180_000);
  const young = await fakeLine(request, `Nueva ${uid()}`);
  const old = await fakeLine(request, `Vieja ${uid()}`);
  await sql("UPDATE groups_numbers SET created_at = datetime('now', '-30 days') WHERE id = ?", [old]);

  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/en/app/lines/settings?tab=numbers', { waitUntil: 'networkidle' });
    // La nota va en el detalle de la línea, no en la fila.
    await expect(lineRow(page, young).getByTestId('line-warmup-note')).toHaveCount(0);
    await openLine(lineRow(page, young));
    await expect(lineRow(page, young).getByTestId('line-warmup-note')).toBeVisible();
    await openLine(lineRow(page, old));
    await expect(lineRow(page, old).getByTestId('line-detail')).toBeVisible();
    await expect(lineRow(page, old).getByTestId('line-warmup-note')).toHaveCount(0);
    expect(await overflow(page), `numbers ${width}`).toBeLessThanOrEqual(0);
  }

  // 21 destinatarios desde una línea de hoy (tope sugerido: 20): aviso; con 20, nada.
  const chats = await seedChats(young, 21);
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(`/en/app/lines/broadcasts/new?chats=${chats.join(',')}`, { waitUntil: 'networkidle' });
    await page.locator('form.gr-composer-page select').first().selectOption(young);
    await page.locator('.gr-recipients input[type="search"]').fill('Warm');
    await page.locator('.gr-recipients .gr-detail-head button').first().click();
    const warning = page.getByTestId('broadcast-warmup-warning');
    await expect(warning).toBeVisible();
    expect(await overflow(page), `composer ${width}`).toBeLessThanOrEqual(0);
    await page.locator('.gr-recipients .gr-pick-list input[type="checkbox"]:checked').first().uncheck();
    await expect(warning).toHaveCount(0);
  }

  // Desde la línea vieja, el mismo envío no avisa.
  const oldChats = await seedChats(old, 21);
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(`/en/app/lines/broadcasts/new?chats=${oldChats.join(',')}`, { waitUntil: 'networkidle' });
  await page.locator('form.gr-composer-page select').first().selectOption(old);
  await page.locator('.gr-recipients input[type="search"]').fill('Warm');
  await page.locator('.gr-recipients .gr-detail-head button').first().click();
  await expect(page.locator('.gr-recipients .gr-pick-list input[type="checkbox"]:checked')).toHaveCount(21);
  await expect(page.getByTestId('broadcast-warmup-warning')).toHaveCount(0);
});
