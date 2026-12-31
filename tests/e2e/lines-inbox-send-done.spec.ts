import fs from 'node:fs';
import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { e2eDb } from './helpers/db';
import { switchLook } from './helpers/look';
import { waLinkIp } from './helpers/wa-link';

/**
 * Enviar y cerrar (como "Enviar y archivar" de Front y el ⌘⌥Enter del correo de Inbox), en las dos apps de chat,
 * con el WhatsApp falso: Ctrl+Alt+Enter (⌘⌥Enter en Mac) en el campo manda el mensaje y, en Lines, cierra el chat;
 * en Inbox lo marca hecho y sale de la bandeja. El aviso trae Deshacer. Enter solo sigue mandando sin cerrar. La
 * lista de atajos lo muestra. En los cinco aspectos, claro y oscuro, a 1280 y a 390, sin scroll de costado. Cada
 * test con su persona (el aspecto es de la cuenta); el estado se mira en la base; todo por testid, rol o atributos.
 */

test.describe.configure({ timeout: 480_000 });

const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;
const SHOTS = process.env.E2E_SHOTS_DIR ?? (process.env.CI ? 'e2e-results/shots' : '');
const uid = () => Math.random().toString(36).slice(2, 8);
const phone = () => `54911${Math.floor(1_000_000 + Math.random() * 8_999_999)}`;

async function sql<T = Record<string, unknown>>(query: string, args: Array<string | number> = []): Promise<T[]> {
  const db = e2eDb();
  try {
    return (await db.execute({ sql: query, args })).rows as unknown as T[];
  } finally {
    db.close();
  }
}

async function newPerson(browser: Browser, baseURL: string, tag: string): Promise<{ ctx: BrowserContext; email: string }> {
  const email = `${tag}-${uid()}@own-e2e.test`;
  const ctx = await browser.newContext({ baseURL });
  await ctx.addCookies([{ name: 'zs_e2e_as', value: email, url: baseURL }]);
  const res = await ctx.request.post('/api/onboarding', { data: { kind: 'full', mode: 'personal', name: tag, locale: 'en' } });
  expect(res.ok(), await res.text()).toBe(true);
  expect((await ctx.request.post('/api/tours', { data: { kind: 'off', off: true } })).ok()).toBe(true);
  return { ctx, email };
}

const noSideScroll = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

test('Lines: Ctrl+Alt+Enter manda y cierra el chat, con Deshacer, en los cinco aspectos', async ({ browser, baseURL }, testInfo) => {
  const { ctx } = await newPerson(browser, baseURL!, 'lines-send-done');
  const page = await ctx.newPage();
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));
  if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
  try {
    const created = await ctx.request.post('/api/groups/numbers', { data: { provider: 'fake', name: `Send ${uid()}` } });
    expect(created.ok(), await created.text()).toBe(true);
    const { id: numberId } = (await created.json()) as { id: string };
    await ctx.request.post(`/api/groups/numbers/${numberId}/connect`, { data: { action: 'connect' } });
    await expect
      .poll(async () => ((await (await ctx.request.get(`/api/groups/numbers/${numberId}/connect`)).json()) as { status: string }).status, { timeout: 10_000 })
      .toBe('connected');
    const hook = ((await (await ctx.request.get(`/api/groups/numbers/${numberId}`)).json()) as { webhookUrl: string }).webhookUrl;
    const p = phone();
    const res = await ctx.request.post(new URL(hook).pathname, {
      data: { events: [{ type: 'message', chatId: `${p}@c.us`, isGroup: false, fromMe: false, senderPhone: p, senderName: `Send${uid()}`, providerMessageId: `s-${uid()}`, body: 'hola' }] },
    });
    expect(res.ok()).toBe(true);
    const [chat] = await sql<{ id: string }>('SELECT id FROM groups_chats WHERE number_id = ?', [numberId]);
    expect(chat, 'chat de prueba').toBeTruthy();
    const id = String(chat.id);
    const status = async () => (await sql<{ status: string }>('SELECT status FROM groups_chats WHERE id = ?', [id]))[0]?.status;
    const sent = async (body: string) => Number((await sql<{ n: number }>("SELECT COUNT(*) AS n FROM groups_messages WHERE chat_id = ? AND direction = 'out' AND body = ?", [id, body]))[0].n);

    // Sin chat elegido, la lista de atajos trae Enviar y cerrar.
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/en/app/lines/inbox', { waitUntil: 'networkidle' });
    await expect(page.locator('[data-testid="wa-shortcuts"] [data-shortcut="sendDone"]')).toBeVisible({ timeout: 60_000 });

    const field = page.locator('.wa-composer textarea').first();
    const action = page.getByTestId('toast-action');

    // Enter solo manda y el chat sigue abierto.
    await page.goto(`/en/app/lines/inbox/${id}`, { waitUntil: 'networkidle' });
    await field.fill('primero');
    await field.press('Enter');
    await expect.poll(() => sent('primero')).toBe(1);
    expect(await status()).toBe('open');

    // Ctrl+Alt+Enter manda y cierra; Deshacer lo reabre. En cada aspecto, claro y oscuro, a 1280 y a 390.
    let n = 0;
    for (const look of LOOKS) {
      await switchLook(page, look, ctx.request);
      for (const width of [1280, 390]) {
        for (const theme of ['light', 'dark'] as const) {
          await ctx.addCookies([{ name: 'zs_theme', value: theme, url: baseURL! }]);
          await test.step(`${look}/${theme}/${width}`, async () => {
            const body = `listo ${++n}`;
            await page.setViewportSize({ width, height: width < 500 ? 844 : 800 });
            await page.goto(`/en/app/lines/inbox/${id}`, { waitUntil: 'networkidle' });
            await expect(page.locator('html')).toHaveAttribute('data-look', look);
            await field.fill(body);
            await field.press('Control+Alt+Enter');
            await expect(action).toBeVisible();
            await expect.poll(() => sent(body)).toBe(1);
            await expect.poll(status).toBe('closed');
            // El campo quedó vacío y no escribió nada de más.
            await expect(field).toHaveValue('');
            expect(await noSideScroll(page)).toBeLessThanOrEqual(1);
            if (width < 500) {
              // En el teléfono el aviso con Deshacer queda arriba de la caja de escribir, sin taparla.
              const toastBox = (await action.boundingBox())!;
              const composer = (await page.getByTestId('lines-composer').boundingBox())!;
              expect(toastBox.y + toastBox.height).toBeLessThanOrEqual(composer.y + 1);
            }
            const shot = `lines-send-done-${look}-${theme}-${width}.png`;
            await page.screenshot({ path: SHOTS ? `${SHOTS}/${shot}` : testInfo.outputPath(shot) });
            await action.click();
            await expect.poll(status).toBe('open');
          });
        }
      }
    }

    // Un chat ya cerrado: solo manda (sigue cerrado, sin aviso de cerrado).
    await switchLook(page, 'current', ctx.request);
    await page.setViewportSize({ width: 1280, height: 800 });
    expect((await ctx.request.patch(`/api/groups/chats/${id}`, { data: { status: 'closed' } })).ok()).toBe(true);
    await page.goto(`/en/app/lines/inbox/${id}`, { waitUntil: 'networkidle' });
    await field.fill('ya cerrado');
    await field.press('Control+Alt+Enter');
    await expect.poll(() => sent('ya cerrado')).toBe(1);
    expect(await status()).toBe('closed');
    await expect(action).toHaveCount(0);
    expect(errors).toEqual([]);
  } finally {
    await ctx.close();
  }
});

test('Inbox: Ctrl+Alt+Enter manda y marca hecho el chat de WhatsApp, con Deshacer, en los cinco aspectos', async ({ browser, baseURL }, testInfo) => {
  const { ctx, email } = await newPerson(browser, baseURL!, 'inbox-send-done');
  const page = await ctx.newPage();
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));
  if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
  try {
    await ctx.request.post('/api/inbox/whatsapp', waLinkIp());
    await expect
      .poll(async () => ((await (await ctx.request.get('/api/inbox/whatsapp')).json()) as { state: { status: string } }).state.status, { timeout: 10_000 })
      .toBe('connected');
    const [acc] = await sql<{ id: string; webhook_secret: string }>(
      "SELECT a.id, a.webhook_secret FROM inbox_accounts a JOIN users u ON u.id = a.owner_id WHERE a.kind = 'whatsapp' AND u.email = ?",
      [email],
    );
    expect(acc, 'cuenta de WhatsApp de prueba').toBeTruthy();
    const p = phone();
    const name = `Send${uid()}`;
    const res = await ctx.request.post(`/api/inbox/webhook/${acc.id}/${acc.webhook_secret}`, {
      data: { events: [{ type: 'message', chatId: `${p}@s.whatsapp.net`, isGroup: false, fromMe: false, senderPhone: p, senderName: name, providerMessageId: `s-${uid()}`, body: 'hola' }] },
    });
    expect(res.ok()).toBe(true);
    const [thread] = await sql<{ id: string }>('SELECT id FROM inbox_threads WHERE account_id = ?', [String(acc.id)]);
    expect(thread, 'chat de prueba').toBeTruthy();
    const id = String(thread.id);
    const doneAt = async () => (await sql<{ done_at: string | null }>('SELECT done_at FROM inbox_threads WHERE id = ?', [id]))[0]?.done_at ?? null;
    const sent = async (body: string) => Number((await sql<{ n: number }>('SELECT COUNT(*) AS n FROM inbox_messages WHERE thread_id = ? AND from_me = 1 AND body = ?', [id, body]))[0].n);

    // La ayuda (?) trae Enviar y marcar hecho entre los atajos de chat.
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/en/app/inbox', { waitUntil: 'networkidle' });
    await page.keyboard.press('?');
    await expect(page.locator('[data-testid="wa-shortcuts"] [data-shortcut="sendDone"]')).toBeVisible();
    await page.keyboard.press('Escape');

    const field = page.locator('.ib-wa-thread .wa-composer textarea').first();
    const action = page.getByTestId('toast-action');
    const row = page.locator(`[data-testid="inbox-row"][data-thread="${id}"]`);

    // Enter solo manda y el chat sigue en la bandeja.
    await page.goto(`/en/app/inbox?t=${id}`, { waitUntil: 'networkidle' });
    await field.fill('primero');
    await field.press('Enter');
    await expect.poll(() => sent('primero')).toBe(1);
    expect(await doneAt()).toBeNull();

    let n = 0;
    for (const look of LOOKS) {
      await switchLook(page, look, ctx.request);
      for (const width of [1280, 390]) {
        for (const theme of ['light', 'dark'] as const) {
          await ctx.addCookies([{ name: 'zs_theme', value: theme, url: baseURL! }]);
          await test.step(`${look}/${theme}/${width}`, async () => {
            const body = `listo ${++n}`;
            await page.setViewportSize({ width, height: width < 500 ? 844 : 800 });
            await page.goto(`/en/app/inbox?t=${id}`, { waitUntil: 'networkidle' });
            await expect(page.locator('html')).toHaveAttribute('data-look', look);
            await field.fill(body);
            await field.press('Control+Alt+Enter');
            await expect.poll(() => sent(body)).toBe(1);
            await expect.poll(doneAt).not.toBeNull();
            await expect(action).toBeVisible();
            // Sale de la bandeja (como E).
            await expect(row).toHaveCount(0);
            expect(await noSideScroll(page)).toBeLessThanOrEqual(1);
            const shot = `inbox-send-done-${look}-${theme}-${width}.png`;
            await page.screenshot({ path: SHOTS ? `${SHOTS}/${shot}` : testInfo.outputPath(shot) });
            await action.click();
            await expect.poll(doneAt).toBeNull();
          });
        }
      }
    }
    await switchLook(page, 'current', ctx.request);
    expect(errors).toEqual([]);
  } finally {
    await ctx.close();
  }
});
