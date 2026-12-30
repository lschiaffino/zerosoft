import { expect, test, type APIRequestContext, type Locator } from '@playwright/test';
import { e2eDb } from './helpers/db';
import { ownWorkspace } from './helpers/own-workspace';
import { waLinkIp } from './helpers/wa-link';

/**
 * Aspecto Retro: la etiqueta de la fila abierta se lee. La fila abierta es una selección de Windows (azul con texto
 * blanco, verde azulado en oscuro) y la etiqueta de Lines seguía en el gris tinta: 1,1:1 en claro y 3,8:1 en oscuro.
 * El punto de color lleva un filete blanco, en Lines y en Inbox. Claro y oscuro, cuenta propia, datos inventados.
 */

const email = ownWorkspace('lines-retro-row-label');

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

/** El punto de color de la etiqueta tiene su filete (una sombra que no es "none"). */
async function outlined(dot: Locator, label: string) {
  await expect.poll(() => dot.evaluate((n) => getComputedStyle(n).boxShadow), { message: `${label} filete` }).not.toBe('none');
}

async function inbound(request: APIRequestContext, path: string, name: string, who = phone()) {
  const res = await request.post(path, {
    data: {
      events: [
        { type: 'message', chatId: `${who}@s.whatsapp.net`, isGroup: false, fromMe: false, senderPhone: who, senderName: name, providerMessageId: `rl-${uid()}`, body: 'Hello', timestamp: new Date().toISOString() },
      ],
    },
  });
  expect(res.ok(), await res.text()).toBe(true);
  return who;
}

test('Retro: la etiqueta de la fila abierta se lee en Lines e Inbox, en claro y en oscuro', async ({ page, request, context, baseURL }) => {
  test.setTimeout(300_000);
  // Lines: una línea falsa con un chat que tiene una etiqueta violeta.
  const line = await request.post('/api/groups/numbers', { data: { provider: 'fake', name: `RL ${uid()}` } });
  expect(line.ok(), await line.text()).toBe(true);
  const { id: numberId } = (await line.json()) as { id: string };
  await request.post(`/api/groups/numbers/${numberId}/connect`, { data: { action: 'connect' } });
  const { webhookUrl } = (await (await request.get(`/api/groups/numbers/${numberId}`)).json()) as { webhookUrl: string };
  await inbound(request, new URL(webhookUrl).pathname, `RL ${uid()}`);
  let chatId = '';
  await expect
    .poll(async () => {
      chatId = String((await sql('SELECT id FROM groups_chats WHERE number_id = ?', [numberId]))[0]?.id ?? '');
      return chatId;
    })
    .not.toBe('');
  const label = (await (await request.post('/api/groups/labels', { data: { name: `Lbl ${uid()}`, color: 'purple' } })).json()) as { id: string };
  expect((await request.patch(`/api/groups/chats/${chatId}`, { data: { labelIds: [label.id] } })).ok()).toBe(true);

  // Inbox: el WhatsApp vinculado con un chat en una carpeta. La fila de un chat de WhatsApp solo muestra las carpetas
  // con IA (RowLabels, onlyAi): la carpeta lleva una regla de IA para que su etiqueta salga en la fila.
  const linked = await request.post('/api/inbox/whatsapp', waLinkIp());
  expect(linked.ok(), await linked.text()).toBe(true);
  const [acc] = await sql("SELECT a.id, a.webhook_secret FROM inbox_accounts a JOIN users u ON u.id = a.owner_id WHERE a.kind = 'whatsapp' AND u.email = ?", [email]);
  const handle = await inbound(request, `/api/inbox/webhook/${acc.id}/${acc.webhook_secret}`, `RL ${uid()}`);
  let threadId = '';
  await expect
    .poll(async () => {
      threadId = String((await sql('SELECT id FROM inbox_threads WHERE account_id = ? AND handle = ?', [String(acc.id), handle]))[0]?.id ?? '');
      return threadId;
    })
    .not.toBe('');
  const made = await request.post('/api/inbox/folders', { data: { name: `Fld ${uid()}`, ai: { prompt: 'presupuestos de prueba', skipInbox: false, markRead: false } } });
  expect(made.ok(), await made.text()).toBe(true);
  const { folder } = (await made.json()) as { folder: { id: string } };
  const added = await request.post('/api/inbox/threads', { data: { ids: [threadId], action: 'addFolder', folderId: folder.id } });
  expect(added.ok(), await added.text()).toBe(true);

  expect((await request.put('/api/profile/look', { data: { look: 'retro' } })).ok()).toBe(true);
  try {
    await page.setViewportSize({ width: 1280, height: 800 });
    for (const theme of ['light', 'dark'] as const) {
      await context.addCookies([{ name: 'zs_theme', value: theme, url: baseURL! }]);

      await test.step(`Lines ${theme}`, async () => {
        await page.goto(`/en/app/lines/inbox/${chatId}`);
        await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
        const row = page.locator(`[data-testid="chat-row"][data-chat-id="${chatId}"] .gr-row`);
        await expect(row).toHaveClass(/is-active/, { timeout: 60_000 });
        await page.mouse.move(0, 0);
        await legible(row.locator('.gr-label'), `Lines ${theme}`);
        await outlined(row.locator('.gr-label i'), `Lines ${theme}`);
      });

      await test.step(`Inbox ${theme}`, async () => {
        await page.goto('/en/app/inbox');
        const item = page.locator(`[data-testid="inbox-row"][data-thread-id="${threadId}"]`);
        await item.locator('.ib-row-btn').click();
        await expect(item).toHaveClass(/is-open/, { timeout: 60_000 });
        await page.mouse.move(0, 0);
        await legible(item.getByTestId('inbox-row-label').locator('.ib-label-name'), `Inbox ${theme}`);
        await outlined(item.getByTestId('inbox-row-label').locator('.ib-label-dot'), `Inbox ${theme}`);
      });
    }
  } finally {
    await request.put('/api/profile/look', { data: { look: 'current' } });
  }
});
