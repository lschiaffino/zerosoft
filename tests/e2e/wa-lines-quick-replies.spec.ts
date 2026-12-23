import { expect, test, type APIRequestContext } from '@playwright/test';
import { e2eDb } from './helpers/db';
import { ownWorkspace } from './helpers/own-workspace';

/**
 * Lines, respuestas rápidas (Instant Reply, components/inbox/InstantReplies.tsx dentro de
 * components/groups/ChatThread.tsx), como ya tiene Inbox, con el WhatsApp y el modelo falsos. Abrir el chat no pide
 * nada; tocar el campo vacío con el último mensaje del cliente muestra tres opciones; una (con el mouse, o flecha
 * arriba, flechas y Enter) queda en el campo para revisarla y nada se manda. Con el último mensaje del equipo no
 * aparecen, y la solapa de nota interna tampoco las muestra. Se ve en los cinco aspectos, claro y oscuro, a 1280 y a
 * 390, sin scroll de costado. Nombres y números inventados; por rol, id y testid.
 */

test.describe.configure({ timeout: 480_000 });

ownWorkspace('wa-lines-quick-replies');
const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;
const uid = () => Math.random().toString(36).slice(2, 8);

async function query<T>(sql: string, args: string[]): Promise<T[]> {
  const db = e2eDb();
  try {
    return (await db.execute({ sql, args })).rows as unknown as T[];
  } finally {
    db.close();
  }
}

/** Un número falso conectado y un chat cuyo último mensaje es del cliente. */
async function linesChat(request: APIRequestContext): Promise<{ chatId: string }> {
  const created = await request.post('/api/groups/numbers', { data: { provider: 'fake', name: `Quick ${uid()}` } });
  const { id: numberId } = (await created.json()) as { id: string };
  await request.post(`/api/groups/numbers/${numberId}/connect`, { data: { action: 'connect' } });
  await expect.poll(async () => ((await (await request.get(`/api/groups/numbers/${numberId}/connect`)).json()) as { status: string }).status, { timeout: 30_000 }).toBe('connected');
  const { webhookUrl } = (await (await request.get(`/api/groups/numbers/${numberId}`)).json()) as { webhookUrl: string };
  const p = `54911${Math.floor(10_000_000 + Math.random() * 89_999_999)}`;
  const jid = `${p}@s.whatsapp.net`;
  const event = {
    type: 'message',
    chatId: jid,
    isGroup: false,
    fromMe: false,
    senderPhone: p,
    senderName: `Paula ${uid()}`,
    providerMessageId: `lq-${uid()}`,
    body: 'Can we meet on Thursday?',
    timestamp: new Date().toISOString(),
  };
  expect((await request.post(new URL(webhookUrl).pathname, { data: { events: [event] } })).ok()).toBe(true);
  const [chat] = await query<{ id: string }>('SELECT id FROM groups_chats WHERE number_id = ? AND provider_chat_id = ?', [numberId, jid]);
  const chatId = String(chat.id);
  // La ruta responde tres opciones con el modelo falso (y compila antes que la pantalla la pida con next dev).
  const warm = await request.post(`/api/groups/chats/${chatId}/draft`, { data: { mode: 'quick' }, timeout: 180_000 });
  expect(warm.ok()).toBe(true);
  expect(((await warm.json()) as { options: string[] }).options).toHaveLength(3);
  return { chatId };
}

test('Lines: quick replies on touching the field, never sent on their own, in the five looks', async ({ page, request, baseURL }, testInfo) => {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));
  expect((await request.put('/api/profile/look', { data: { look: 'current' } })).ok()).toBe(true);
  const { chatId } = await linesChat(request);
  const field = page.getByTestId('composer-input');
  const quick = page.getByTestId('lines-quick-replies');
  const options = quick.getByTestId('lines-quick-reply');
  const sent = async () => Number((await query<{ n: number }>("SELECT COUNT(*) AS n FROM groups_messages WHERE chat_id = ? AND direction = 'out'", [chatId]))[0].n);
  let asked = 0;
  page.on('request', (r) => {
    if (r.method() === 'POST' && r.url().includes(`/api/groups/chats/${chatId}/draft`) && r.postData()?.includes('"quick"')) asked++;
  });

  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(`/en/app/lines/inbox/${chatId}`, { waitUntil: 'networkidle' });
  await expect(field).toBeVisible({ timeout: 90_000 });
  // Abrir el chat no le pide nada a la IA.
  await expect(quick).toHaveCount(0);
  expect(asked).toBe(0);
  await field.click();
  await expect(options).toHaveCount(3, { timeout: 60_000 });
  await expect(quick).toHaveAttribute('role', 'group');
  expect(asked).toBe(1);
  await page.screenshot({ path: testInfo.outputPath('lines-quick-shown.png') });

  // Con el mouse: la opción queda en el campo con el foco, las opciones se van y no sale nada.
  const first = (await options.first().textContent())!.trim();
  await options.first().click();
  await expect(field).toHaveValue(first);
  await expect(field).toBeFocused();
  await expect(quick).toHaveCount(0);
  expect(await sent()).toBe(0);

  // Con el teclado: campo vacío, flecha arriba a la primera, flecha derecha a la segunda, Esc vuelve al campo.
  await field.fill('');
  await expect(options).toHaveCount(3);
  await field.press('ArrowUp');
  await expect(options.first()).toBeFocused();
  await page.keyboard.press('ArrowRight');
  await expect(options.nth(1)).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(field).toBeFocused();
  await field.press('ArrowUp');
  await page.keyboard.press('ArrowLeft');
  await expect(options.last()).toBeFocused();
  const last = (await options.last().textContent())!.trim();
  await page.keyboard.press('Enter');
  await expect(field).toHaveValue(last);
  await expect(field).toBeFocused();
  expect(await sent()).toBe(0);
  // Pedidas una vez por mensaje: volver a vaciar el campo no pregunta de nuevo.
  expect(asked).toBe(1);

  // La nota interna no es para el cliente: ahí no aparecen.
  await field.fill('');
  await page.locator('[role="tab"].wa-mode-note').click();
  await expect(quick).toHaveCount(0);
  await page.locator('[role="tab"].wa-mode-reply').click();

  // Mandarla: el último mensaje es del equipo y las opciones ya no aparecen.
  await field.click();
  await field.fill(last);
  await field.press('Enter');
  await expect.poll(sent, { timeout: 30_000 }).toBe(1);
  await expect(field).toHaveValue('');
  await field.click();
  await expect(quick).toHaveCount(0);

  // De nuevo un mensaje del cliente al final (borrando el del equipo) para recorrer los aspectos.
  await query("DELETE FROM groups_messages WHERE chat_id = ? AND direction = 'out'", [chatId]);
  for (const [i, look] of LOOKS.entries()) {
    expect((await request.put('/api/profile/look', { data: { look } })).ok()).toBe(true);
    for (const [j, width] of [1280, 390].entries()) {
      const theme = (i + j) % 2 === 0 ? 'light' : 'dark';
      await page.context().addCookies([{ name: 'zs_theme', value: theme, url: baseURL! }]);
      await test.step(`${look}/${theme}/${width}`, async () => {
        await page.setViewportSize({ width, height: width < 500 ? 844 : 900 });
        await page.goto(`/en/app/lines/inbox/${chatId}`, { waitUntil: 'networkidle' });
        await expect(page.locator('html')).toHaveAttribute('data-look', look);
        await expect(field).toBeVisible({ timeout: 60_000 });
        await field.fill('');
        await field.click();
        await expect(options).toHaveCount(3, { timeout: 60_000 });
        const composer = (await page.locator('.gr-composer').boundingBox())!;
        for (const el of await options.all()) {
          const box = (await el.boundingBox())!;
          expect(box.x).toBeGreaterThanOrEqual(composer.x - 1);
          expect(box.x + box.width).toBeLessThanOrEqual(composer.x + composer.width + 1);
        }
        // Hover estable: pasar por una opción no mueve las otras.
        const before = (await options.last().boundingBox())!;
        await options.first().hover();
        expect((await options.last().boundingBox())!.y).toBe(before.y);
        expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
        await page.screenshot({ path: testInfo.outputPath(`lines-quick-${look}-${theme}-${width}.png`) });
      });
    }
  }
  expect((await request.put('/api/profile/look', { data: { look: 'current' } })).ok()).toBe(true);
  expect(errors).toEqual([]);
});
