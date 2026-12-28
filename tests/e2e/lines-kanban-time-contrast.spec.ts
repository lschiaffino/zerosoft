import { expect, test, type APIRequestContext, type Locator, type Page } from '@playwright/test';
import { e2eDb } from './helpers/db';
import { ownWorkspace } from './helpers/own-workspace';

/**
 * El kanban de la bandeja de Lines: la hora de cada tarjeta se lee (4,5:1 como mínimo contra el fondo de la tarjeta)
 * leída, sin leer, esperando respuesta (reloj ámbar) y vencida (reloj rojo), en la columna, con el mouse encima y con
 * la tarjeta abierta, en los cinco aspectos, en claro y en oscuro, a 1280 y a 390. También los otros textos chicos
 * del tablero: la vista previa, el nombre de un chat silenciado, el contador de cada columna y la nota de arriba.
 * La hora de un chat sin leer sigue en otro color que la de uno leído. Inbox no tiene kanban (solo la lista, que
 * cubre lines-row-time-contrast). Cuenta propia, datos inventados.
 */

test.describe.configure({ timeout: 1_200_000 });

ownWorkspace('lines-kanban-time');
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

/** Contraste WCAG del texto contra el fondo que tiene debajo (los fondos de los ancestros compuestos, con su alfa). */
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
  // Texto chico: AA pide 4,5:1. Se mide hasta que termina la transición del fondo de la tarjeta.
  await expect.soft.poll(() => contrast(el), { message: `${label}: contraste`, timeout: 5_000 }).toBeGreaterThanOrEqual(4.5);
}

const color = (el: Locator) => el.evaluate((n) => getComputedStyle(n).color);

async function inbound(request: APIRequestContext, path: string, name: string) {
  const who = phone();
  const res = await request.post(path, {
    data: {
      events: [
        { type: 'message', chatId: `${who}@s.whatsapp.net`, isGroup: false, fromMe: false, senderPhone: who, senderName: name, providerMessageId: `kt-${uid()}`, body: 'Hello', timestamp: new Date().toISOString() },
      ],
    },
  });
  expect(res.ok(), await res.text()).toBe(true);
}

/** Con KT_SHOTS=<carpeta> guarda capturas para la pasada visual. */
async function shot(page: Page, name: string) {
  if (process.env.KT_SHOTS) await page.screenshot({ path: `${process.env.KT_SHOTS}/${name}.png` });
}

test('Lines: la hora y los textos chicos del kanban se leen en cada aspecto, claro y oscuro, a 1280 y a 390', async ({ page, request, context, baseURL }) => {
  // Una línea falsa con cinco chats; el estado de cada uno se arma en la base. Un nombre largo, para ver que no rompe.
  const tag = uid();
  const line = await request.post('/api/groups/numbers', { data: { provider: 'fake', name: `KT ${tag}` } });
  expect(line.ok(), await line.text()).toBe(true);
  const { id: numberId } = (await line.json()) as { id: string };
  await request.post(`/api/groups/numbers/${numberId}/connect`, { data: { action: 'connect' } });
  await expect.poll(async () => ((await (await request.get(`/api/groups/numbers/${numberId}/connect`)).json()) as { status: string }).status, { timeout: 30_000 }).toBe('connected');
  const { webhookUrl } = (await (await request.get(`/api/groups/numbers/${numberId}`)).json()) as { webhookUrl: string };
  const hook = new URL(webhookUrl).pathname;
  for (let i = 0; i < 5; i++) await inbound(request, hook, i === 0 ? `Hora con un nombre bastante largo para la tarjeta ${tag}` : `Hora ${i} ${tag}`);
  let chats: string[] = [];
  await expect
    .poll(async () => {
      chats = (await sql('SELECT id FROM groups_chats WHERE number_id = ? ORDER BY id', [numberId])).map((r) => String(r.id));
      return chats.length;
    })
    .toBe(5);
  const [unreadId, readId, waitingId, lateId, mutedId] = chats;
  // El estado de cada chat; se vuelve a armar en cada paso (abrir una tarjeta la marca leída).
  const arrange = async () => {
    const now = new Date().toISOString();
    const later = new Date(Date.now() + 7 * 86_400_000).toISOString();
    await sql('UPDATE groups_chats SET unread_count = 1, awaiting_since = NULL, flagged_at = NULL WHERE id = ?', [unreadId]);
    await sql('UPDATE groups_chats SET unread_count = 0, awaiting_since = NULL, flagged_at = NULL WHERE id = ?', [readId]);
    await sql('UPDATE groups_chats SET unread_count = 0, awaiting_since = ?, flagged_at = NULL WHERE id = ?', [now, waitingId]);
    await sql('UPDATE groups_chats SET unread_count = 0, awaiting_since = ?, flagged_at = ? WHERE id = ?', [now, now, lateId]);
    await sql('UPDATE groups_chats SET unread_count = 2, awaiting_since = NULL, flagged_at = NULL, muted_until = ? WHERE id = ?', [later, mutedId]);
  };

  // El kanban prendido, en el tablero del equipo, sin etapas (la nota de arriba invita a crear una).
  expect((await request.put('/api/groups/kanban', { data: { on: true, board: 'team' } })).ok()).toBe(true);
  await arrange();
  // El tablero ya trae las cinco tarjetas (con next dev, además, la ruta queda compilada).
  await expect
    .poll(async () => {
      const res = await request.get('/api/groups/kanban?board=team');
      const body = (await res.json().catch(() => null)) as { columns?: Array<{ cards: Array<{ id: string }> }> } | null;
      return (body?.columns ?? []).flatMap((c) => c.cards.map((x) => x.id)).filter((id) => chats.includes(id)).length;
    }, { timeout: 120_000 })
    .toBe(5);
  // Con next dev cada ruta compila en su primer pedido: el chat abierto, antes de pasar el mouse por las tarjetas
  // (el enlace de la tarjeta lo precarga).
  expect((await request.get('/en/app/lines/inbox')).status()).toBe(200);
  expect((await request.get(`/en/app/lines/inbox/${readId}`)).status()).toBe(200);

  const looks = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;
  const card = (id: string) => page.locator(`[data-testid="kanban-card"][data-chat-id="${id}"]`);
  const time = (id: string) => card(id).getByTestId('kanban-card-time');
  const times = { unread: time(unreadId), read: time(readId), waiting: time(waitingId), late: time(lateId), muted: time(mutedId) };
  // Con next dev, una ruta que compila por primera vez puede recargar la página a mitad de la carga del tablero: se
  // vuelve a abrir hasta que el tablero trae las tarjetas.
  const openBoard = () =>
    expect(async () => {
      await page.goto('/en/app/lines/inbox');
      await expect(page.getByTestId('lines-kanban')).toBeVisible({ timeout: 45_000 });
      await expect(times.unread).toHaveClass(/is-unread/, { timeout: 45_000 });
    }).toPass({ timeout: 300_000 });
  try {
    for (const size of [
      { width: 1280, height: 800 },
      { width: 390, height: 800 },
    ]) {
      const wide = size.width >= 1024;
      await page.setViewportSize(size);
      for (const look of looks) {
        expect((await request.put('/api/profile/look', { data: { look } })).ok()).toBe(true);
        for (const theme of ['light', 'dark'] as const) {
          await context.addCookies([{ name: 'zs_theme', value: theme, url: baseURL! }]);
          const tag = `${look}/${theme}/${size.width}`;
          await test.step(`kanban ${tag}`, async () => {
            await arrange();
            await openBoard();
            await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
            await expect(page.locator('html')).toHaveAttribute('data-look', look);
            await expect(times.read).not.toHaveClass(/is-(unread|waiting|overdue)/);
            await expect(times.waiting).toHaveClass(/is-waiting/);
            await expect(times.late).toHaveClass(/is-overdue/);
            await expect(card(mutedId)).toHaveClass(/is-muted/);
            await page.mouse.move(size.width - 2, size.height - 2);
            for (const [k, el] of Object.entries(times)) await legible(el, `${tag} hora ${k}`);
            expect(await color(times.unread), `${tag}: sin leer y leída del mismo color`).not.toBe(await color(times.read));
            await legible(card(readId).getByTestId('kanban-card-preview'), `${tag} vista previa`);
            await legible(card(mutedId).getByTestId('kanban-card-name'), `${tag} nombre silenciado`);
            await legible(card(mutedId).getByTestId('kanban-card-preview'), `${tag} vista previa silenciada`);
            await legible(page.getByTestId('kanban-column-count').first(), `${tag} contador`);
            await legible(page.getByTestId('kanban-no-stages'), `${tag} nota`);
            // Sin scroll lateral de la página.
            expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), `${tag}: scroll lateral`).toBeLessThanOrEqual(1);
            await shot(page, `kanban-${look}-${theme}-${size.width}`);
            if (!wide) return;
            // Con el mouse encima.
            for (const [k, el] of Object.entries(times)) {
              await el.hover();
              await legible(el, `${tag} hora ${k} con el mouse`);
            }
            await card(readId).hover();
            await legible(card(readId).getByTestId('kanban-card-preview'), `${tag} vista previa con el mouse`);
          });
        }
      }
    }
    // Abierta: el chat va en un panel a la derecha y la tarjeta sigue a la vista en la primera columna, marcada.
    await page.setViewportSize({ width: 1280, height: 800 });
    for (const look of looks) {
      expect((await request.put('/api/profile/look', { data: { look } })).ok()).toBe(true);
      for (const theme of ['light', 'dark'] as const) {
        await context.addCookies([{ name: 'zs_theme', value: theme, url: baseURL! }]);
        const tag = `${look}/${theme}/1280`;
        await test.step(`kanban ${tag} abierta`, async () => {
          await arrange();
          await openBoard();
          await expect(page.locator('html')).toHaveAttribute('data-look', look);
          for (const id of [unreadId, waitingId, lateId, readId]) {
            await card(id).getByRole('link').click();
            await expect(card(id)).toHaveClass(/is-open/, { timeout: 60_000 });
            await page.mouse.move(2, 798);
            await legible(time(id), `${tag} hora abierta`);
          }
          await legible(card(readId).getByTestId('kanban-card-preview'), `${tag} vista previa abierta`);
          await shot(page, `kanban-${look}-${theme}-1280-open`);
        });
      }
    }
  } finally {
    await request.put('/api/profile/look', { data: { look: 'current' } }).catch(() => null);
    await request.put('/api/groups/kanban', { data: { on: false } }).catch(() => null);
  }
});
