import { expect, test, type APIRequestContext, type Locator } from '@playwright/test';
import { e2eDb } from './helpers/db';
import { ownWorkspace } from './helpers/own-workspace';
import { waLinkIp } from './helpers/wa-link';

/**
 * Aspecto Retro: la hora de un chat sin leer en la lista de Lines y de Inbox se lee. Iba en el color de selección: en
 * oscuro, verde azulado sobre negro (4,4:1) y sobre la fila gris del mouse (2,8:1); en la fila marcada, del mismo
 * color que el fondo. Claro y oscuro, cuenta propia, datos inventados.
 */

const email = ownWorkspace('lines-retro-unread-time');

const uid = () => Math.random().toString(36).slice(2, 8);
const phone = () => `1555${Math.floor(1_000_000 + Math.random() * 8_999_999)}`;

async function sql(statement: string, args: Array<string | number | null> = []): Promise<Array<Record<string, unknown>>> {
  const db = e2eDb();
  try {
    return (await db.execute({ sql: statement, args })).rows as unknown as Array<Record<string, unknown>>;
  } finally {
    db.close();
  }
}

/** Contraste WCAG del texto contra el primer fondo opaco de arriba. */
const contrast = (el: Locator) =>
  el.evaluate((node) => {
    const rgb = (c: string) => (c.match(/[\d.]+/g) ?? []).slice(0, 4).map(Number);
    let n: Element | null = node;
    let bg = [0, 0, 0, 0];
    while (n && (bg.length < 3 || bg[3] === 0)) {
      bg = rgb(getComputedStyle(n).backgroundColor);
      if (bg.length === 3) bg.push(1);
      n = n.parentElement;
    }
    const lum = ([r, g, b]: number[]) => {
      const f = (v: number) => {
        const s = v / 255;
        return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
      };
      return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
    };
    const x = lum(rgb(getComputedStyle(node).color));
    const y = lum(bg.slice(0, 3));
    return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
  });

async function legible(el: Locator, label: string) {
  await expect(el).toBeVisible({ timeout: 60_000 });
  // Texto chico: AA pide 4,5:1. Se mide hasta que termina la transición del fondo de la fila.
  await expect.poll(() => contrast(el), { message: `${label} contraste`, timeout: 5_000 }).toBeGreaterThanOrEqual(4.5);
}

async function inbound(request: APIRequestContext, path: string, name: string, who = phone()) {
  const res = await request.post(path, {
    data: {
      events: [
        { type: 'message', chatId: `${who}@s.whatsapp.net`, isGroup: false, fromMe: false, senderPhone: who, senderName: name, providerMessageId: `ut-${uid()}`, body: 'Hello', timestamp: new Date().toISOString() },
      ],
    },
  });
  expect(res.ok(), await res.text()).toBe(true);
  return who;
}

test('Retro: la hora de un chat sin leer se lee en Lines e Inbox, en claro y en oscuro', async ({ page, request, context, baseURL }) => {
  test.setTimeout(300_000);
  // Lines: una línea falsa con dos chats sin leer.
  const line = await request.post('/api/groups/numbers', { data: { provider: 'fake', name: `UT ${uid()}` } });
  expect(line.ok(), await line.text()).toBe(true);
  const { id: numberId } = (await line.json()) as { id: string };
  await request.post(`/api/groups/numbers/${numberId}/connect`, { data: { action: 'connect' } });
  const { webhookUrl } = (await (await request.get(`/api/groups/numbers/${numberId}`)).json()) as { webhookUrl: string };
  const hook = new URL(webhookUrl).pathname;
  for (const i of [1, 2]) await inbound(request, hook, `UT ${i} ${uid()}`);
  let lineChats: string[] = [];
  await expect
    .poll(async () => {
      lineChats = (await sql('SELECT id FROM groups_chats WHERE number_id = ?', [numberId])).map((r) => String(r.id));
      return lineChats.length;
    })
    .toBe(2);

  // Inbox: el WhatsApp vinculado con dos chats sin leer.
  const linked = await request.post('/api/inbox/whatsapp', waLinkIp());
  expect(linked.ok(), await linked.text()).toBe(true);
  const [acc] = await sql("SELECT a.id, a.webhook_secret FROM inbox_accounts a JOIN users u ON u.id = a.owner_id WHERE a.kind = 'whatsapp' AND u.email = ?", [email]);
  const handles = [await inbound(request, `/api/inbox/webhook/${acc.id}/${acc.webhook_secret}`, `UT ${uid()}`), await inbound(request, `/api/inbox/webhook/${acc.id}/${acc.webhook_secret}`, `UT ${uid()}`)];
  let threads: string[] = [];
  await expect
    .poll(async () => {
      threads = [];
      for (const h of handles) {
        const [r] = await sql('SELECT id FROM inbox_threads WHERE account_id = ? AND handle = ?', [String(acc.id), h]);
        if (r) threads.push(String(r.id));
      }
      return threads.length;
    })
    .toBe(2);

  expect((await request.put('/api/profile/look', { data: { look: 'retro' } })).ok()).toBe(true);
  try {
    await page.setViewportSize({ width: 1280, height: 800 });
    for (const theme of ['light', 'dark'] as const) {
      await context.addCookies([{ name: 'zs_theme', value: theme, url: baseURL! }]);

      await test.step(`Lines ${theme}`, async () => {
        await page.goto('/en/app/lines/inbox');
        await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
        const [a, b] = lineChats.map((id) => page.locator(`[data-testid="chat-row"][data-chat-id="${id}"]`));
        await legible(a.locator('.gr-row-time.is-unread'), `Lines ${theme}`);
        // Con el mouse encima la fila pasa a gris.
        await b.locator('.gr-row').hover();
        await legible(b.locator('.gr-row-time.is-unread'), `Lines ${theme} con el mouse`);
      });

      await test.step(`Inbox ${theme}`, async () => {
        await page.goto('/en/app/inbox');
        const [a, b] = threads.map((id) => page.locator(`[data-testid="inbox-row"][data-thread-id="${id}"]`));
        await legible(a.locator('.wa-row-time.is-unread'), `Inbox ${theme}`);
        await b.locator('.ib-row-btn').hover();
        await legible(b.locator('.wa-row-time.is-unread'), `Inbox ${theme} con el mouse`);
        // Marcada con la casilla: la fila va en el color de selección y la hora no puede ser de ese mismo color.
        await a.getByRole('checkbox').check();
        await expect(a).toHaveClass(/is-selected/);
        await page.mouse.move(0, 0);
        await legible(a.locator('.wa-row-time.is-unread'), `Inbox ${theme} marcada`);
        await a.getByRole('checkbox').uncheck();
      });
    }
  } finally {
    await request.put('/api/profile/look', { data: { look: 'current' } });
  }
});
