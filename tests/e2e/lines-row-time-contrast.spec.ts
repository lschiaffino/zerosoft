import { expect, test, type APIRequestContext, type Locator, type Page } from '@playwright/test';
import { e2eDb } from './helpers/db';
import { ownWorkspace } from './helpers/own-workspace';
import { waLinkIp } from './helpers/wa-link';
import { switchLook } from './helpers/look';

/**
 * La hora a la derecha de cada fila de la lista de chats, en Lines y en Inbox, se lee: 4,5:1 como mínimo contra el
 * fondo de la fila (en la lista, con el mouse encima, abierta y, en Inbox, marcada), en los cinco aspectos, en claro y
 * en oscuro, y en el estilo de chats zerosoft. Leída, sin leer, esperando respuesta (reloj ámbar) y vencida (reloj
 * rojo). Antes el verde de sin leer daba 1,8:1 en claro, el gris en la fila abierta 3,9:1 en oscuro y el ámbar 3,3:1.
 * La hora de un chat sin leer sigue en otro color que la de uno leído. Cuenta propia, datos inventados.
 */

test.describe.configure({ timeout: 600_000 });

const email = ownWorkspace('lines-row-time');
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

/** Contraste WCAG de la hora contra el fondo que tiene debajo (los fondos de los ancestros compuestos, con su alfa). */
const contrast = (el: Locator) =>
  el.evaluate((node) => {
    // rgb()/rgba() en 0-255; color-mix() sale como color(srgb r g b / a), en 0-1.
    const nums = (c: string) => {
      const n = (c.replace(/^color\(srgb/, '').match(/[\d.]+/g) ?? []).map(Number);
      return c.startsWith('color(srgb') ? n.map((v, i) => (i < 3 ? v * 255 : v)) : n;
    };
    const chain: Element[] = [];
    for (let x: Element | null = node; x; x = x.parentElement) chain.unshift(x);
    let bg = [255, 255, 255];
    for (const x of chain) {
      const [r, g, b, a = 1] = nums(getComputedStyle(x).backgroundColor);
      if (r === undefined) continue;
      bg = [r * a + bg[0] * (1 - a), g * a + bg[1] * (1 - a), b * a + bg[2] * (1 - a)];
    }
    const [r, g, b, a = 1] = nums(getComputedStyle(node).color);
    const fg = [r * a + bg[0] * (1 - a), g * a + bg[1] * (1 - a), b * a + bg[2] * (1 - a)];
    const lum = ([R, G, B]: number[]) => {
      const f = (v: number) => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
      return 0.2126 * f(R) + 0.7152 * f(G) + 0.0722 * f(B);
    };
    const [hi, lo] = [lum(fg), lum(bg)].sort((p, q) => q - p);
    return (hi + 0.05) / (lo + 0.05);
  });

async function legible(el: Locator, label: string) {
  await expect(el).toBeVisible({ timeout: 60_000 });
  // Texto chico: AA pide 4,5:1. Se mide hasta que termina la transición del fondo de la fila.
  await expect.soft.poll(() => contrast(el), { message: `${label}: contraste`, timeout: 5_000 }).toBeGreaterThanOrEqual(4.5);
}

const color = (el: Locator) => el.evaluate((n) => getComputedStyle(n).color);

async function inbound(request: APIRequestContext, path: string): Promise<string> {
  const who = phone();
  const res = await request.post(path, {
    data: {
      events: [
        { type: 'message', chatId: `${who}@s.whatsapp.net`, isGroup: false, fromMe: false, senderPhone: who, senderName: `Hora ${uid()}`, providerMessageId: `rt-${uid()}`, body: 'Hello', timestamp: new Date().toISOString() },
      ],
    },
  });
  expect(res.ok(), await res.text()).toBe(true);
  return who;
}

/** Con RT_SHOTS=<carpeta> guarda capturas para la pasada visual. */
async function shot(page: Page, name: string) {
  if (process.env.RT_SHOTS) await page.screenshot({ path: `${process.env.RT_SHOTS}/${name}.png` });
}

/** El mouse lejos de la lista (sin el hover). */
const away = (page: Page) => page.mouse.move(1270, 790);

test('Lines e Inbox: la hora de la fila se lee en cada aspecto, claro y oscuro, en la lista, con el mouse y abierta', async ({ page, request, context, baseURL }) => {
  // Lines: una línea falsa con cuatro chats; el estado de cada uno se arma en la base.
  const line = await request.post('/api/groups/numbers', { data: { provider: 'fake', name: `RT ${uid()}` } });
  expect(line.ok(), await line.text()).toBe(true);
  const { id: numberId } = (await line.json()) as { id: string };
  await request.post(`/api/groups/numbers/${numberId}/connect`, { data: { action: 'connect' } });
  await expect.poll(async () => ((await (await request.get(`/api/groups/numbers/${numberId}/connect`)).json()) as { status: string }).status, { timeout: 30_000 }).toBe('connected');
  const { webhookUrl } = (await (await request.get(`/api/groups/numbers/${numberId}`)).json()) as { webhookUrl: string };
  const hook = new URL(webhookUrl).pathname;
  for (let i = 0; i < 4; i++) await inbound(request, hook);
  let chats: string[] = [];
  await expect
    .poll(async () => {
      chats = (await sql('SELECT id FROM groups_chats WHERE number_id = ? ORDER BY id', [numberId])).map((r) => String(r.id));
      return chats.length;
    })
    .toBe(4);
  const [unreadId, readId, waitingId, lateId] = chats;
  const now = new Date().toISOString();
  await sql('UPDATE groups_chats SET unread_count = 1, awaiting_since = NULL, flagged_at = NULL WHERE id = ?', [unreadId]);
  await sql('UPDATE groups_chats SET unread_count = 0, awaiting_since = NULL, flagged_at = NULL WHERE id = ?', [readId]);
  await sql('UPDATE groups_chats SET unread_count = 0, awaiting_since = ?, flagged_at = NULL WHERE id = ?', [now, waitingId]);
  await sql('UPDATE groups_chats SET unread_count = 0, awaiting_since = ?, flagged_at = ? WHERE id = ?', [now, now, lateId]);

  // Inbox: el WhatsApp vinculado con un chat sin leer y uno leído.
  const linked = await request.post('/api/inbox/whatsapp', waLinkIp());
  expect(linked.ok(), await linked.text()).toBe(true);
  const [acc] = await sql("SELECT a.id, a.webhook_secret FROM inbox_accounts a JOIN users u ON u.id = a.owner_id WHERE a.kind = 'whatsapp' AND u.email = ?", [email]);
  const ihook = `/api/inbox/webhook/${acc.id}/${acc.webhook_secret}`;
  const handles = [await inbound(request, ihook), await inbound(request, ihook)];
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
  const [iUnreadId, iReadId] = threads;
  await sql('UPDATE inbox_threads SET unread = 1 WHERE id = ?', [iUnreadId]);
  await sql('UPDATE inbox_threads SET unread = 0 WHERE id = ?', [iReadId]);

  const cases: Array<{ look: string; style: 'whatsapp' | 'zerosoft' }> = [
    ...(['current', 'lines', 'classic', 'liquid', 'retro'] as const).map((look) => ({ look, style: 'whatsapp' as const })),
    { look: 'current', style: 'zerosoft' },
    { look: 'retro', style: 'zerosoft' },
  ];
  await page.setViewportSize({ width: 1280, height: 800 });
  try {
    for (const { look, style } of cases) {
      await switchLook(page, look, request);
      expect((await request.put('/api/chat-style', { data: { style } })).ok()).toBe(true);
      for (const theme of ['light', 'dark'] as const) {
        await context.addCookies([{ name: 'zs_theme', value: theme, url: baseURL! }]);
        const tag = `${look}/${style}/${theme}`;

        await test.step(`Lines ${tag}`, async () => {
          await page.goto('/en/app/lines/inbox');
          await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
          await expect(page.locator('html')).toHaveAttribute('data-look', look);
          await expect(page.locator('.gr-inbox')).toHaveAttribute('data-chat-style', style);
          const row = (id: string) => page.locator(`[data-testid="chat-row"][data-chat-id="${id}"]`).filter({ visible: true });
          const time = {
            unread: row(unreadId).locator('.gr-row-time.is-unread'),
            read: row(readId).locator('.gr-row-time:not(.is-unread):not(.is-waiting):not(.is-overdue)'),
            waiting: row(waitingId).locator('.gr-row-time.is-waiting'),
            late: row(lateId).locator('.gr-row-time.is-overdue'),
          };
          await away(page);
          for (const [k, el] of Object.entries(time)) await legible(el, `Lines ${tag} ${k}`);
          // Sin leer se distingue de leída por el color.
          expect(await color(time.unread), `Lines ${tag}: sin leer y leída del mismo color`).not.toBe(await color(time.read));
          for (const [k, el] of Object.entries(time)) {
            await el.hover();
            await legible(el, `Lines ${tag} ${k} con el mouse`);
          }
          for (const id of [readId, waitingId, lateId]) {
            await row(id).locator('.gr-row').click();
            await expect(row(id).locator('.gr-row')).toHaveClass(/is-active/);
            await away(page);
            await legible(row(id).locator('.gr-row-time'), `Lines ${tag} abierta`);
          }
          await shot(page, `lines-${look}-${style}-${theme}`);
        });

        await test.step(`Inbox ${tag}`, async () => {
          await page.goto('/en/app/inbox');
          await expect(page.locator('.ib-app.gr-inbox')).toHaveAttribute('data-chat-style', style);
          // Solo la fila que se ve: mientras la página termina de llegar (streaming), React puede tener por un instante otra
          // copia escondida de la lista, y el modo estricto la contaba como una segunda hora (falló así en el CI).
          const row = (id: string) => page.locator(`[data-testid="inbox-row"][data-thread-id="${id}"]`).filter({ visible: true });
          const unread = row(iUnreadId).locator('.wa-row-time.is-unread');
          const read = row(iReadId).locator('.wa-row-time:not(.is-unread)');
          await away(page);
          await legible(unread, `Inbox ${tag} sin leer`);
          await legible(read, `Inbox ${tag} leída`);
          expect(await color(unread), `Inbox ${tag}: sin leer y leída del mismo color`).not.toBe(await color(read));
          await row(iUnreadId).locator('.ib-row-btn').hover();
          await legible(unread, `Inbox ${tag} sin leer con el mouse`);
          await row(iReadId).locator('.ib-row-btn').hover();
          await legible(read, `Inbox ${tag} leída con el mouse`);
          // Marcada con la casilla.
          await row(iUnreadId).getByRole('checkbox').check();
          await expect(row(iUnreadId)).toHaveClass(/is-selected/);
          await away(page);
          await legible(unread, `Inbox ${tag} sin leer marcada`);
          await row(iUnreadId).getByRole('checkbox').uncheck();
          // Abierta.
          await row(iReadId).locator('.ib-row-btn').click();
          await expect(row(iReadId)).toHaveClass(/is-open/);
          await away(page);
          await legible(row(iReadId).locator('.wa-row-time'), `Inbox ${tag} abierta`);
          await shot(page, `inbox-${look}-${style}-${theme}`);
        });
      }
    }
  } finally {
    await request.put('/api/profile/look', { data: { look: 'current' } }).catch(() => null);
    await request.put('/api/chat-style', { data: { style: 'whatsapp' } }).catch(() => null);
  }
});
