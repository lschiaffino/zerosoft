import { expect, test, type APIRequestContext } from '@playwright/test';
import { e2eDb } from './helpers/db';
import { ownWorkspace } from './helpers/own-workspace';
import { waLinkIp } from './helpers/wa-link';

/**
 * Inbox, respuestas rápidas en un chat de WhatsApp (Instant Reply, components/inbox/InstantReplies.tsx dentro de
 * components/inbox/wa/WaComposer.tsx) con el WhatsApp y el modelo falsos. Abrir el chat no pide nada; tocar el campo
 * vacío con el último mensaje de la otra persona muestra tres opciones; una (con el mouse, o flecha arriba, flechas y
 * Enter) queda en el campo para revisarla y nada se manda. Con el último mensaje propio no aparecen. Se ve en los cinco
 * aspectos, claro y oscuro, a 1280 y a 390, sin scroll de costado. Nombres y números inventados; por rol, id y testid.
 */

test.describe.configure({ timeout: 480_000 });

const email = ownWorkspace('wa-quick-replies');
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

/** Vincula el WhatsApp falso y devuelve un chat cuyo último mensaje es de la otra persona. */
async function waChat(request: APIRequestContext): Promise<{ threadId: string; events: (list: unknown[]) => Promise<void>; jid: string }> {
  expect((await request.post('/api/inbox/whatsapp', waLinkIp())).ok()).toBe(true);
  await expect.poll(async () => ((await (await request.get('/api/inbox/whatsapp')).json()) as { state: { status: string } }).state.status, { timeout: 20_000 }).toBe('connected');
  const [acc] = await query<{ id: string; webhook_secret: string }>("SELECT a.id, a.webhook_secret FROM inbox_accounts a JOIN users u ON u.id = a.owner_id WHERE a.kind = 'whatsapp' AND u.email = ?", [email]);
  expect(acc, 'cuenta de WhatsApp falsa').toBeTruthy();
  const events = async (list: unknown[]) => expect((await request.post(`/api/inbox/webhook/${acc.id}/${acc.webhook_secret}`, { data: { events: list } })).ok()).toBe(true);
  const jid = `54911${Math.floor(10_000_000 + Math.random() * 89_999_999)}@s.whatsapp.net`;
  await events([
    {
      type: 'message',
      chatId: jid,
      isGroup: false,
      fromMe: false,
      senderPhone: jid.replace(/@.*/, ''),
      senderName: `Paula ${uid()}`,
      providerMessageId: `e2e-${uid()}`,
      body: 'Can we meet on Thursday?',
      timestamp: new Date().toISOString(),
    },
  ]);
  const [thread] = await query<{ id: string }>('SELECT id FROM inbox_threads WHERE account_id = ? AND external_id = ?', [String(acc.id), jid]);
  const threadId = String(thread.id);
  // Con next dev (E2E_DEV) las rutas compilan en el primer pedido: que no sea el de la pantalla.
  for (const url of [`/api/inbox/threads/${threadId}`, '/api/inbox/state']) expect((await request.get(url, { timeout: 180_000 })).ok(), url).toBe(true);
  expect((await request.post('/api/inbox/ai', { data: { action: 'quick', threadId }, timeout: 180_000 })).ok()).toBe(true);
  return { threadId, events, jid };
}

test('quick replies in a WhatsApp chat: on touching the field, never sent on their own', async ({ page, request, baseURL }, testInfo) => {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));
  expect((await request.put('/api/profile/look', { data: { look: 'current' } })).ok()).toBe(true);
  const { threadId } = await waChat(request);
  const field = page.getByTestId('composer-input');
  const quick = page.getByTestId('ib-quick-replies');
  const options = quick.getByTestId('ib-quick-reply');
  const sent = async () => Number((await query<{ n: number }>('SELECT COUNT(*) AS n FROM inbox_messages WHERE thread_id = ? AND from_me = 1', [threadId]))[0].n);

  await page.goto(`/en/app/inbox?t=${threadId}`, { waitUntil: 'networkidle' });
  await expect(field).toBeVisible({ timeout: 90_000 });
  // Abrir el chat no le pide nada a la IA.
  await expect(quick).toHaveCount(0);
  await field.click();
  await expect(options).toHaveCount(3, { timeout: 60_000 });
  await expect(quick).toHaveAttribute('role', 'group');
  await page.screenshot({ path: testInfo.outputPath('wa-quick-shown.png') });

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

  // Mandarla: el último mensaje es propio y las opciones ya no aparecen.
  await field.press('Enter');
  await expect.poll(sent, { timeout: 30_000 }).toBe(1);
  await expect(field).toHaveValue('');
  await field.click();
  await expect(quick).toHaveCount(0);

  // De nuevo un mensaje de la otra persona (borrando el propio) para recorrer los aspectos.
  await query('DELETE FROM inbox_messages WHERE thread_id = ? AND from_me = 1', [threadId]);
  for (const [i, look] of LOOKS.entries()) {
    expect((await request.put('/api/profile/look', { data: { look } })).ok()).toBe(true);
    for (const [j, width] of [1280, 390].entries()) {
      const theme = (i + j) % 2 === 0 ? 'light' : 'dark';
      await page.context().addCookies([{ name: 'zs_theme', value: theme, url: baseURL! }]);
      await test.step(`${look}/${theme}/${width}`, async () => {
        await query("UPDATE inbox_threads SET draft = '' WHERE id = ?", [threadId]);
        await page.setViewportSize({ width, height: width < 500 ? 844 : 900 });
        await page.goto(`/en/app/inbox?t=${threadId}`, { waitUntil: 'networkidle' });
        await expect(page.locator('html')).toHaveAttribute('data-look', look);
        await expect(field).toBeVisible({ timeout: 60_000 });
        await field.fill('');
        await field.click();
        await expect(options).toHaveCount(3, { timeout: 60_000 });
        const composer = (await page.locator('.ib-wa-composer').boundingBox())!;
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
        await page.screenshot({ path: testInfo.outputPath(`wa-quick-${look}-${theme}-${width}.png`) });
      });
    }
  }
  expect((await request.put('/api/profile/look', { data: { look: 'current' } })).ok()).toBe(true);
  expect(errors).toEqual([]);
});
