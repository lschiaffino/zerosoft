import { expect, test, type Browser, type Locator, type Page } from '@playwright/test';
import { e2eDb } from './helpers/db';
import { switchLook } from './helpers/look';
import { waLinkIp } from './helpers/wa-link';

/**
 * Ediciones anteriores de un mensaje (Inbox y Lines, con el WhatsApp falso): un mensaje editado dos veces en WhatsApp
 * muestra "Editado" como botón, y al tocarlo, el texto de ahora y las dos versiones de antes (la más nueva primero).
 * En la compu, un cuadro al lado del mensaje que cierra con Esc o con un clic afuera; en el teléfono (390, con el dedo),
 * una hoja desde abajo con un blanco de 40 px. Un mensaje editado antes de guardar versiones dice "Editado" sin lista.
 * En los aspectos Actual y Retro, claro y oscuro. Con EH_SHOTS=<carpeta> guarda capturas.
 *
 * Nombres y textos inventados.
 */

test.describe.configure({ timeout: 420_000 });

const uid = () => Math.random().toString(36).slice(2, 8);
const V1 = 'Nos juntamos el martes a las 10';
const V2 = 'Nos juntamos el miércoles a las 10';
const V3 = 'Nos juntamos el miércoles a las 11 en la oficina';
const OLD = 'Mensaje editado hace tiempo';

async function sql(statement: string, args: Array<string | number> = []): Promise<Array<Record<string, unknown>>> {
  const db = e2eDb();
  try {
    return (await db.execute({ sql: statement, args })).rows as unknown as Array<Record<string, unknown>>;
  } finally {
    db.close();
  }
}

function events(gid: string, title: string): { events: Array<Record<string, unknown>>; oldId: string } {
  const tag = uid();
  const pid = `eh-${tag}`;
  const base = { type: 'message', chatId: gid, chatName: title, isGroup: true, fromMe: false, senderPhone: '15550004004', senderName: 'Dana Edita' };
  const t0 = Date.now() - 3_600_000;
  return {
    oldId: `old-${tag}`,
    events: [
      { ...base, providerMessageId: `old-${tag}`, body: OLD, timestamp: new Date(t0 - 60_000).toISOString() },
      { ...base, providerMessageId: pid, body: V1, timestamp: new Date(t0).toISOString() },
      { type: 'edit', chatId: gid, providerMessageId: pid, body: V2, at: new Date(t0 + 60_000).toISOString() },
      { type: 'edit', chatId: gid, providerMessageId: pid, body: V3, at: new Date(t0 + 120_000).toISOString() },
      // El mismo aviso otra vez (un reintento): no agrega una versión.
      { type: 'edit', chatId: gid, providerMessageId: pid, body: V3, at: new Date(t0 + 120_000).toISOString() },
    ],
  };
}

async function phone(browser: Browser, baseURL: string | undefined, theme: string): Promise<Page> {
  const ctx = await browser.newContext({ baseURL, viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  await ctx.addCookies([{ name: 'zs_theme', value: theme, url: baseURL! }]);
  return ctx.newPage();
}

async function check(page: Page, thread: Locator, opts: { touch: boolean; shot: string }) {
  const msg = thread.locator('.gr-msg', { hasText: V3 });
  await expect(msg).toBeVisible({ timeout: 60_000 });
  // El editado de antes: "Editado" sin lista.
  const old = thread.locator('.gr-msg', { hasText: OLD });
  await expect(old.locator('.wa-edited')).toBeVisible();
  await expect(old.getByTestId('msg-edit-history')).toHaveCount(0);

  const btn = msg.getByTestId('msg-edit-history');
  await msg.scrollIntoViewIfNeeded();
  await expect(btn).toBeVisible();
  await expect(btn).toHaveAttribute('aria-expanded', 'false');
  if (opts.touch) {
    // Un blanco de 40 px de alto: 18 px arriba y abajo del centro del texto todavía es el botón.
    const box = (await btn.boundingBox())!;
    const hits = await page.evaluate(
      ({ x, y }) => [y - 18, y + 18].map((yy) => Boolean(document.elementFromPoint(x, yy)?.closest('[data-testid="msg-edit-history"]'))),
      { x: box.x + box.width / 2, y: box.y + box.height / 2 },
    );
    expect(hits).toEqual([true, true]);
    await btn.tap();
  } else {
    await btn.click();
  }
  const pop = page.getByTestId('msg-edit-history-pop');
  await expect(pop).toBeVisible();
  await expect(btn).toHaveAttribute('aria-expanded', 'true');
  await expect(pop.getByTestId('msg-edit-history-current')).toHaveText(V3);
  const versions = pop.getByTestId('msg-edit-history-version');
  await expect(versions).toHaveCount(2);
  await expect(versions.nth(0)).toContainText(V2);
  await expect(versions.nth(1)).toContainText(V1);
  await expect(versions.nth(0).locator('time')).toHaveAttribute('datetime', /^\d{4}-\d{2}-\d{2}T/);
  if (opts.touch) await expect(pop).toHaveClass(/is-sheet/);
  else await expect(pop).not.toHaveClass(/is-sheet/);
  // Entra en la ventana, sin scroll de costado.
  const pb = (await pop.boundingBox())!;
  const vw = page.viewportSize()!.width;
  expect(pb.x).toBeGreaterThanOrEqual(0);
  expect(pb.x + pb.width).toBeLessThanOrEqual(vw + 1);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
  const dir = process.env.EH_SHOTS;
  if (dir) await page.screenshot({ path: `${dir}/${opts.shot}.png` });

  if (opts.touch) {
    // Un toque afuera (el fondo de la hoja) la cierra.
    await page.touchscreen.tap(vw / 2, 40);
    await expect(pop).toBeHidden();
  } else {
    // Esc la cierra y el foco vuelve a "Editado"; un clic afuera también.
    await page.keyboard.press('Escape');
    await expect(pop).toBeHidden();
    await expect(btn).toBeFocused();
    await btn.click();
    await expect(pop).toBeVisible();
    await page.mouse.click(5, page.viewportSize()!.height / 2);
    await expect(pop).toBeHidden();
  }
}

async function walk(browser: Browser, page: Page, baseURL: string, app: string, open: (p: Page) => Promise<Locator>) {
  for (const look of ['current', 'retro']) {
    await switchLook(page, look);
    for (const theme of ['light', 'dark']) {
      await page.context().addCookies([{ name: 'zs_theme', value: theme, url: baseURL }]);
      await check(page, await open(page), { touch: false, shot: `${app}-${look}-1280-${theme}` });
      const p = await phone(browser, baseURL, theme);
      try {
        await check(p, await open(p), { touch: true, shot: `${app}-${look}-390-${theme}` });
      } finally {
        await p.context().close();
      }
    }
  }
  await switchLook(page, 'current');
  await page.context().addCookies([{ name: 'zs_theme', value: 'light', url: baseURL }]);
}

test('Inbox: un mensaje editado dos veces muestra las dos versiones de antes', async ({ browser, page, request, baseURL }) => {
  await page.setViewportSize({ width: 1280, height: 860 });
  await request.post('/api/inbox/whatsapp', waLinkIp());
  await expect.poll(async () => ((await (await request.get('/api/inbox/whatsapp')).json()) as { state: { status: string } }).state.status, { timeout: 10_000 }).toBe('connected');
  const [acc] = await sql("SELECT a.id, a.webhook_secret FROM inbox_accounts a JOIN users u ON u.id = a.owner_id WHERE a.kind = 'whatsapp' AND u.email = 'demo@zerosoft.ai'");
  const gid = `1203635${Math.floor(1e9 + Math.random() * 8e9)}@g.us`;
  const title = `Ediciones Inbox ${uid()}`;
  const seed = events(gid, title);
  const res = await request.post(`/api/inbox/webhook/${acc.id}/${acc.webhook_secret}`, { data: { events: seed.events } });
  expect(res.ok(), await res.text()).toBe(true);
  // Editado antes de que se guardaran versiones: la marca sin lista.
  await sql("UPDATE inbox_messages SET edited = 1 WHERE external_id = ?", [seed.oldId]);
  const [th] = await sql('SELECT id FROM inbox_threads WHERE account_id = ? AND external_id = ?', [String(acc.id), gid]);
  const open = async (p: Page) => {
    await p.goto(`/en/app/inbox?t=${String(th.id)}`, { waitUntil: 'networkidle' });
    await expect(p.locator('.ib-wa-thread').getByRole('heading', { level: 2, name: title })).toBeVisible({ timeout: 60_000 });
    return p.locator('.ib-wa-thread');
  };
  await walk(browser, page, baseURL!, 'inbox', open);
});

test('Lines: un mensaje editado dos veces muestra las dos versiones de antes', async ({ browser, page, request, baseURL }) => {
  await page.setViewportSize({ width: 1280, height: 860 });
  const created = await request.post('/api/groups/numbers', { data: { provider: 'fake', name: `Ediciones ${uid()}` } });
  expect(created.ok()).toBe(true);
  const { id: numberId } = (await created.json()) as { id: string };
  try {
    await request.post(`/api/groups/numbers/${numberId}/connect`, { data: { action: 'connect' } });
    await expect
      .poll(async () => ((await (await request.get(`/api/groups/numbers/${numberId}/connect`)).json()) as { status: string }).status, { timeout: 10_000 })
      .toBe('connected');
    const { webhookUrl } = (await (await request.get(`/api/groups/numbers/${numberId}`)).json()) as { webhookUrl: string };
    const gid = `1203636${Math.floor(1e9 + Math.random() * 8e9)}@g.us`;
    const title = `Ediciones Lines ${uid()}`;
    const seed = events(gid, title);
    const res = await request.post(new URL(webhookUrl).pathname, { data: { events: seed.events } });
    expect(res.ok(), await res.text()).toBe(true);
    let chatId = '';
    await expect
      .poll(async () => {
        chatId = String((await sql('SELECT id FROM groups_chats WHERE name = ?', [title]))[0]?.id ?? '');
        return chatId;
      })
      .not.toBe('');
    await sql('UPDATE groups_messages SET edited_at = created_at WHERE chat_id = ? AND provider_message_id = ?', [chatId, seed.oldId]);
    const open = async (p: Page) => {
      await p.goto(`/en/app/lines/inbox/${chatId}`, { waitUntil: 'networkidle' });
      return p.locator('.wa-thread');
    };
    await walk(browser, page, baseURL!, 'lines', open);
  } finally {
    await request.delete(`/api/groups/numbers/${numberId}`).catch(() => null);
  }
});
