import path from 'path';
import { e2eDb } from './helpers/db';
import { expect, test, type APIRequestContext, type Browser, type Page } from '@playwright/test';

/**
 * Lines: "Recordame si no responde" en las tareas de un chat (como Front y el recordatorio de Inbox), contra el
 * proveedor falso. La casilla del diálogo de la tarea; la tarea muestra "Si no responde" y, cuando el chat escribe,
 * queda hecha con "Hecha: respondió" y no avisa. Nombres y números inventados. Con LINES_TASK_SHOTS=<carpeta>, el
 * recorrido de capturas en los cinco aspectos, claro y oscuro, a 1280 y 390 (cambia el aspecto del usuario demo:
 * solo a mano, no en CI).
 */

const FIRST_MS = 60_000;
const SHOTS = process.env.LINES_TASK_SHOTS;
const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;

async function sql(statement: string, args: Array<string | number> = []): Promise<Array<Record<string, unknown>>> {
  const db = e2eDb();
  try {
    return (await db.execute({ sql: statement, args })).rows as unknown as Array<Record<string, unknown>>;
  } finally {
    db.close();
  }
}

const uid = () => Math.random().toString(36).slice(2, 8);
const phone = () => `54911${Math.floor(10_000_000 + Math.random() * 89_999_999)}`;

function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
  page.on('response', (res) => {
    if (res.status() >= 500) errors.push(`${res.status()} ${res.url()}`);
  });
  return errors;
}

interface NumberInfo {
  id: string;
  webhookUrl: string;
}

async function fakeNumber(request: APIRequestContext): Promise<NumberInfo> {
  const created = await request.post('/api/groups/numbers', { data: { provider: 'fake', name: `Task ${uid()}` } });
  expect(created.ok()).toBe(true);
  const { id } = (await created.json()) as { id: string };
  await request.post(`/api/groups/numbers/${id}/connect`, { data: { action: 'connect' } });
  await expect
    .poll(async () => ((await (await request.get(`/api/groups/numbers/${id}/connect`)).json()) as { status: string }).status, { timeout: 10_000 })
    .toBe('connected');
  const info = (await (await request.get(`/api/groups/numbers/${id}`)).json()) as { webhookUrl: string };
  return { id, webhookUrl: info.webhookUrl };
}

async function inbound(request: APIRequestContext, n: NumberInfo, chatId: string, body: string, senderName: string) {
  const res = await request.post(new URL(n.webhookUrl).pathname, {
    data: { events: [{ type: 'message', chatId, isGroup: false, fromMe: false, senderPhone: chatId.replace(/@.*/, ''), senderName, providerMessageId: `e2e-${uid()}`, body, timestamp: new Date().toISOString() }] },
  });
  expect(res.ok(), await res.text()).toBe(true);
}

async function newChat(request: APIRequestContext, name: string) {
  const n = await fakeNumber(request);
  const jid = `${phone()}@c.us`;
  await inbound(request, n, jid, 'hola', name);
  const [chat] = await sql('SELECT id FROM groups_chats WHERE number_id = ? AND provider_chat_id = ?', [n.id, jid]);
  return { n, jid, chatId: String(chat.id) };
}

async function openChatPage(page: Page, chatId: string) {
  await page.goto(`/en/app/lines/list/${chatId}`, { waitUntil: 'networkidle' });
  await expect(page.getByTestId('lines-chat-tasks')).toBeVisible({ timeout: FIRST_MS });
}

test.beforeEach(async ({ page }) => {
  test.setTimeout(180_000);
  await page.setViewportSize({ width: 1280, height: 800 });
});

test('una tarea "Solo si no responde" se completa sola cuando el chat escribe', async ({ page, request }) => {
  const errors = watchErrors(page);
  const name = `Task ${uid()}`;
  const { n, jid, chatId } = await newChat(request, name);
  await openChatPage(page, chatId);
  const section = page.getByTestId('lines-chat-tasks');

  await section.getByTestId('lines-task-add').click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  await dialog.getByRole('textbox').first().fill(`Seguir con el presupuesto ${uid()}`);
  const box = dialog.getByTestId('lines-task-unless-reply');
  await expect(box).not.toBeChecked();
  await box.check();
  await dialog.getByTestId('lines-task-create').click();
  // Con next dev, la primera vez se compila la ruta de tareas.
  await expect(dialog).toBeHidden({ timeout: FIRST_MS });

  const item = section.getByTestId('lines-chat-task');
  await expect(item).toHaveCount(1);
  await expect(item.getByTestId('lines-task-if-no-reply')).toBeVisible();
  await expect(item.getByRole('checkbox')).not.toBeChecked();
  const { tasks } = (await (await request.get(`/api/groups/tasks?chat=${chatId}&status=all`)).json()) as { tasks: Array<{ id: string; unlessReply: boolean }> };
  expect(tasks.map((t) => t.unlessReply)).toEqual([true]);

  // El chat responde: la tarea queda hecha y no avisa.
  await inbound(request, n, jid, 'ya lo vi', name);
  await openChatPage(page, chatId);
  await expect(item.getByTestId('lines-task-replied')).toBeVisible();
  await expect(item.getByRole('checkbox')).toBeChecked();
  const [row] = await sql('SELECT replied_at, reminded_for FROM groups_tasks WHERE id = ?', [tasks[0].id]);
  expect(row.replied_at).toBeTruthy();
  expect(row.reminded_for).toBeNull();
  expect(errors, errors.join('\n')).toEqual([]);
});

/* ---------------- Capturas (a mano) ---------------- */

async function setLook(request: APIRequestContext, look: (typeof LOOKS)[number]) {
  const res = await request.put('/api/profile/look', { data: { look } });
  expect(res.ok(), await res.text()).toBe(true);
}

async function shotPage(browser: Browser, baseURL: string, theme: 'light' | 'dark', width: number) {
  const context = await browser.newContext({ baseURL });
  await context.addCookies([{ name: 'zs_theme', value: theme, url: baseURL }]);
  const page = await context.newPage();
  await page.setViewportSize({ width, height: 860 });
  return { context, page };
}

test('capturas en los cinco aspectos, claro y oscuro, 1280 y 390', async ({ browser, baseURL, request }) => {
  test.skip(!SHOTS, 'Solo con LINES_TASK_SHOTS');
  test.setTimeout(900_000);
  const { chatId } = await newChat(request, `Shots ${uid()}`);
  const res = await request.post('/api/groups/tasks', { data: { chatId, title: 'Volver a escribir si no contesta', dueAt: new Date(Date.now() + 86_400_000).toISOString(), unlessReply: true } });
  expect(res.status(), await res.text()).toBe(201);
  try {
    for (const look of LOOKS) {
      await setLook(request, look);
      for (const theme of ['light', 'dark'] as const) {
        for (const width of [1280, 390]) {
          const tag = `${look}-${theme}-${width}`;
          const { context, page } = await shotPage(browser, baseURL!, theme, width);
          const errors = watchErrors(page);
          await openChatPage(page, chatId);
          const section = page.getByTestId('lines-chat-tasks');
          await section.scrollIntoViewIfNeeded();
          await expect(section.getByTestId('lines-task-if-no-reply')).toBeVisible();
          expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
          await page.screenshot({ path: path.join(SHOTS!, `section-${tag}.png`) });
          await section.getByTestId('lines-task-add').click();
          const dialog = page.getByRole('dialog');
          await dialog.getByTestId('lines-task-unless-reply').check();
          await page.screenshot({ path: path.join(SHOTS!, `dialog-${tag}.png`) });
          await page.keyboard.press('Escape');
          await expect(dialog).toBeHidden();
          expect(errors, errors.join('\n')).toEqual([]);
          await context.close();
        }
      }
    }
  } finally {
    await setLook(request, 'current');
  }
});
