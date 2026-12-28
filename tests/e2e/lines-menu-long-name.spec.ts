import { e2eDb } from './helpers/db';
import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { waLinkIp } from './helpers/wa-link';

/**
 * Menú de un mensaje en un grupo, en Lines e Inbox: "Mensaje a <nombre>" con un nombre muy largo ensanchaba el
 * menú hasta ~430 px. Ahora el menú tiene tope (300 px), el texto se corta con "…" y el nombre entero queda en el
 * title; el menú entra en la ventana y Esc lo cierra. Proveedor falso, nombres inventados.
 */

const uid = () => Math.random().toString(36).slice(2, 8);
const LONG = 'Maximiliano Bartolomé Fernández de la Concepción Prueba';

async function sql(statement: string, args: Array<string | number> = []): Promise<Array<Record<string, unknown>>> {
  const db = e2eDb();
  try {
    return (await db.execute({ sql: statement, args })).rows as unknown as Array<Record<string, unknown>>;
  } finally {
    db.close();
  }
}

function groupMessage(title: string, body: string) {
  return {
    type: 'message',
    chatId: `1203630${Math.floor(1e9 + Math.random() * 8e9)}@g.us`,
    isGroup: true,
    chatName: title,
    fromMe: false,
    senderPhone: `54911${Math.floor(10_000_000 + Math.random() * 89_999_999)}`,
    senderName: LONG,
    providerMessageId: `mln-${uid()}`,
    body,
    timestamp: new Date().toISOString(),
  };
}

async function expectCappedMenu(page: Page, body: string) {
  const message = page.getByTestId('wa-message').filter({ hasText: body });
  await expect(message).toBeVisible({ timeout: 30_000 });
  await message.click({ button: 'right' });
  const menu = page.getByRole('menu');
  await expect(menu).toBeVisible();
  const item = menu.getByTestId('menu-messageSender');
  await expect(item).toBeVisible();
  const box = (await menu.boundingBox())!;
  expect(box.width).toBeLessThanOrEqual(301);
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(page.viewportSize()!.width);
  // El texto no entra: se corta con "…" dentro del ítem, y el nombre entero está en el title.
  const label = item.locator('.gr-menu-label');
  expect(await label.evaluate((el) => el.scrollWidth > el.clientWidth && getComputedStyle(el).textOverflow === 'ellipsis')).toBe(true);
  expect(await item.getAttribute('title')).toContain(LONG);
  const itemBox = (await item.boundingBox())!;
  expect(itemBox.x + itemBox.width).toBeLessThanOrEqual(box.x + box.width + 1);
  await page.keyboard.press('Escape');
  await expect(menu).toBeHidden();
}

async function fakeLine(request: APIRequestContext): Promise<string> {
  const created = await request.post('/api/groups/numbers', { data: { provider: 'fake', name: `Menu ${uid()}` } });
  const { id } = (await created.json()) as { id: string };
  await request.post(`/api/groups/numbers/${id}/connect`, { data: { action: 'connect' } });
  await expect.poll(async () => ((await (await request.get(`/api/groups/numbers/${id}/connect`)).json()) as { status: string }).status, { timeout: 10_000 }).toBe('connected');
  const info = (await (await request.get(`/api/groups/numbers/${id}`)).json()) as { webhookUrl: string };
  return new URL(info.webhookUrl).pathname;
}

test('Lines: el menú de un mensaje no se ensancha con un nombre largo', async ({ page, request }) => {
  const hook = await fakeLine(request);
  const title = `Menu largo ${uid()}`;
  const body = `Hola equipo ${uid()}`;
  const res = await request.post(hook, { data: { events: [groupMessage(title, body)] } });
  expect(res.ok(), await res.text()).toBe(true);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/en/app/lines/inbox', { waitUntil: 'networkidle' });
  await page.getByTestId('chat-row').filter({ hasText: title }).getByRole('link').first().click();
  await expectCappedMenu(page, body);
});

test('Inbox: el menú de un mensaje no se ensancha con un nombre largo', async ({ page, request }) => {
  await request.post('/api/inbox/whatsapp', waLinkIp());
  await expect.poll(async () => ((await (await request.get('/api/inbox/whatsapp')).json()) as { state: { status: string } }).state.status, { timeout: 10_000 }).toBe('connected');
  const [acc] = await sql("SELECT a.id, a.webhook_secret FROM inbox_accounts a JOIN users u ON u.id = a.owner_id WHERE a.kind = 'whatsapp' AND u.email = 'demo@zerosoft.ai'");
  const title = `Menu largo ${uid()}`;
  const body = `Hola equipo ${uid()}`;
  const res = await request.post(`/api/inbox/webhook/${acc.id}/${acc.webhook_secret}`, { data: { events: [groupMessage(title, body)] } });
  expect(res.ok()).toBe(true);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/en/app/inbox', { waitUntil: 'networkidle' });
  await page.getByTestId('inbox-row').filter({ hasText: title }).locator('.ib-row-btn').click();
  await expectCappedMenu(page, body);
});
