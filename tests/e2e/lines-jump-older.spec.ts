import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { e2eDb } from './helpers/db';
import { ownWorkspace } from './helpers/own-workspace';
import { detailsTab } from './helpers/details-tab';

/**
 * Lines: ir desde el panel del chat (destacados, notas, Archivos) a un mensaje más viejo que lo cargado. El chat abre
 * con los 200 más nuevos; antes, tocar un destacado de más atrás solo decía "Ese mensaje es más viejo que lo
 * cargado". Ahora carga los anteriores hasta llegar (como un resultado de la búsqueda) y lo marca. A 390 el panel se
 * cierra para ver el mensaje.
 * Cuenta propia: el chat sembrado no se mezcla con la cuenta demo.
 *
 * Nombres, números y textos inventados.
 */

test.describe.configure({ timeout: 300_000 });

ownWorkspace('lines-jump-older');
const uid = () => Math.random().toString(36).slice(2, 8);
const phone = () => `1555${Math.floor(1_000_000 + Math.random() * 8_999_999)}`;

/** Un grupo con un mensaje viejo y 220 después: el viejo queda fuera de los 200 que abre el chat. */
async function seed(request: APIRequestContext, tag: string): Promise<{ chatId: string; messageId: string }> {
  const created = await request.post('/api/groups/numbers', { data: { provider: 'fake', name: `Viejo ${tag}` } });
  expect(created.ok()).toBe(true);
  const { id: numberId } = (await created.json()) as { id: string };
  await request.post(`/api/groups/numbers/${numberId}/connect`, { data: { action: 'connect' } });
  await expect.poll(async () => ((await (await request.get(`/api/groups/numbers/${numberId}/connect`)).json()) as { status: string }).status, { timeout: 30_000 }).toBe('connected');
  const { webhookUrl } = (await (await request.get(`/api/groups/numbers/${numberId}`)).json()) as { webhookUrl: string };
  const gid = `1203630${Math.floor(1e9 + Math.random() * 8e9)}@g.us`;
  const t0 = Date.now() - 6 * 3_600_000;
  // El último sale de acá: deja el chat leído. Con 221 sin leer, el chat abría arriba de lo sin leer y, al estar arriba
  // de todo, cargaba los anteriores solo (el viejo ya quedaba cargado antes de tocar el destacado).
  const ev = (i: number, body: string) => {
    const mine = i === 220;
    return { type: 'message', chatId: gid, isGroup: true, fromMe: mine, senderPhone: mine ? '' : phone(), senderName: mine ? '' : `Beto ${tag}`, providerMessageId: `jo-${tag}-${i}`, timestamp: new Date(t0 + i * 60_000).toISOString(), body, ...(i === 0 ? { chatName: `Grupo ${tag}` } : {}) };
  };
  const events = [ev(0, `La dirección vieja ${tag}`), ...Array.from({ length: 220 }, (_, i) => ev(i + 1, `Mensaje ${i + 1} del grupo`))];
  // En tandas de 60, como wa-chat-jump-date.
  for (let i = 0; i < events.length; i += 60) {
    const res = await request.post(new URL(webhookUrl).pathname, { data: { events: events.slice(i, i + 60) } });
    expect(res.ok(), await res.text()).toBe(true);
  }
  const db = e2eDb();
  try {
    const chatId = String((await db.execute({ sql: 'SELECT id FROM groups_chats WHERE number_id = ? AND provider_chat_id = ?', args: [numberId, gid] })).rows[0].id);
    const messageId = String((await db.execute({ sql: 'SELECT id FROM groups_messages WHERE chat_id = ? AND provider_message_id = ?', args: [chatId, `jo-${tag}-0`] })).rows[0].id);
    const star = await request.post(`/api/groups/messages/${messageId}`, { data: { action: 'star' } });
    expect(star.ok(), await star.text()).toBe(true);
    return { chatId, messageId };
  } finally {
    db.close();
  }
}

async function openFiles(page: Page) {
  // El avatar abre y cierra el panel: se vuelve a tocar solo si un rato después todavía no hay pestañas.
  const tab = page.locator('[role="tab"][data-details-tab="media"]:visible').first();
  for (let i = 0; i < 3 && !(await tab.isVisible()); i++) {
    await page.locator('.gr-thread-head .wa-head-avatar').first().click();
    await tab.waitFor({ state: 'visible', timeout: 45_000 }).catch(() => undefined);
  }
  await detailsTab(page, 'media');
}

for (const [width, scheme] of [
  [1280, 'light'],
  [390, 'dark'],
] as const) {
  test(`Lines: a starred message older than what is loaded opens from the panel (${width}px, ${scheme})`, async ({ page, request }) => {
    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(err.message));
    await page.setViewportSize({ width, height: 844 });
    await page.emulateMedia({ colorScheme: scheme });
    const tag = uid();
    const { chatId, messageId } = await seed(request, tag);

    await page.goto(`/en/app/lines/inbox/${chatId}`, { waitUntil: 'networkidle' });
    await expect(page.locator('.gr-msg').filter({ hasText: 'Mensaje 220 del grupo' })).toHaveCount(1, { timeout: 60_000 });
    // El viejo no está entre lo cargado.
    await expect(page.locator(`#m-${messageId}`)).toHaveCount(0);

    await openFiles(page);
    const item = page.locator('.gr-details').getByTestId('chat-starred-item').filter({ hasText: `La dirección vieja ${tag}` });
    await expect(item).toBeVisible({ timeout: 30_000 });
    await item.click();

    const target = page.locator(`#m-${messageId}`);
    await expect(target).toHaveClass(/is-target/, { timeout: 30_000 });
    await expect(target).toBeInViewport();
    if (width === 390) await expect(page.locator('.gr-details').getByTestId('chat-starred')).toBeHidden();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
    expect(errors).toEqual([]);
  });
}
