import { expect, test, type Locator, type Page } from '@playwright/test';
import { e2eDb } from './helpers/db';
import { ownWorkspace } from './helpers/own-workspace';
import { waLinkIp } from './helpers/wa-link';

/**
 * El menú de un mensaje (clic derecho o la flecha de la burbuja), con un ícono en cada opción en Lines y en Inbox,
 * como el menú del mensaje de WhatsApp. Antes era solo texto. Los íconos y los textos van en columna, el menú entra
 * entero en la ventana, pasar el mouse no lo mueve y Esc lo cierra; en los cinco aspectos, claro y oscuro, a 1280 y
 * a 390, sin scroll de costado. Con el WhatsApp falso; nombres y textos inventados. Por rol, testid y clase.
 */

test.describe.configure({ timeout: 600_000 });

const email = ownWorkspace('wa-msg-icons');
const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;
const SHOTS = process.env.E2E_SHOTS_DIR;
const uid = () => Math.random().toString(36).slice(2, 8);
const phone = () => `54911${Math.floor(1_000_000 + Math.random() * 8_999_999)}`;

async function sql(statement: string, args: Array<string | number> = []): Promise<Array<Record<string, unknown>>> {
  const db = e2eDb();
  try {
    return (await db.execute({ sql: statement, args })).rows as unknown as Array<Record<string, unknown>>;
  } finally {
    db.close();
  }
}

const msg = (jid: string, p: string, name: string, body: string) => ({
  type: 'message',
  chatId: jid,
  isGroup: false,
  fromMe: false,
  senderPhone: p,
  senderName: name,
  providerMessageId: `mi-${uid()}`,
  body,
  timestamp: new Date().toISOString(),
});

/** Manda un mensaje tuyo y espera verlo enviado (si la página no estaba lista, se reintenta). */
async function sendOwn(field: Locator, ticks: Locator) {
  await expect(async () => {
    if (!(await ticks.count())) {
      await field.fill(`ya te lo mando ${uid()}`);
      await field.press('Enter');
    }
    await expect(ticks).toBeVisible({ timeout: 10_000 });
    await expect(ticks).not.toContainText('Sending', { timeout: 15_000 });
  }).toPass({ timeout: 90_000 });
}

/** Clic derecho en la burbuja: cada opción con su ícono, en columna, el menú entero en la ventana y estable. */
async function checkMessageMenu(page: Page, bubble: Locator, tag: string, must: string[]) {
  const vp = page.viewportSize()!;
  await bubble.scrollIntoViewIfNeeded();
  await bubble.click({ button: 'right' });
  const menu = page.getByRole('menu');
  await expect(menu).toBeVisible();
  await expect.poll(async () => (await menu.boundingBox())?.y ?? -1).toBeGreaterThanOrEqual(0);
  // Que termine la entrada (gr-menu-in: translateY y scale 0.99, 120 ms): mientras corre, cada ícono medido de a uno
  // queda corrido hasta ~2 px del anterior (1,72 px en Inbox, Líquido oscuro a 1280, CI del PR #2036).
  await menu.evaluate((el) =>
    Promise.all(
      document
        .getAnimations()
        .filter((a) => {
          const target = a.effect instanceof KeyframeEffect ? a.effect.target : null;
          return target instanceof Element && (target.contains(el) || el.contains(target)) && Number.isFinite(Number(a.effect?.getComputedTiming().endTime));
        })
        .map((a) => a.finished.catch(() => null)),
    ),
  );
  for (const key of must) await expect(menu.locator(`[role="menuitem"][data-key="${key}"]`), `${tag}: falta ${key}`).toBeVisible();
  const items = menu.getByRole('menuitem');
  const n = await items.count();
  expect(n).toBeGreaterThan(4);
  const lefts: number[] = [];
  const textLefts: number[] = [];
  for (let i = 0; i < n; i++) {
    const item = items.nth(i);
    const key = await item.getAttribute('data-key');
    const icon = item.locator('svg').first();
    await expect(icon, `${tag}: ${key} sin ícono`).toBeVisible();
    lefts.push((await icon.boundingBox())!.x);
    textLefts.push(await item.locator('.gr-menu-label').evaluate((el) => {
      const range = document.createRange();
      range.selectNodeContents(el);
      return range.getBoundingClientRect().left;
    }));
  }
  const spread = (xs: number[]) => Math.max(...xs) - Math.min(...xs);
  expect(spread(lefts), `${tag}: íconos en columna`).toBeLessThanOrEqual(1);
  expect(spread(textLefts), `${tag}: textos en columna`).toBeLessThanOrEqual(1);
  expect(Math.min(...textLefts) - Math.max(...lefts), `${tag}: el texto después del ícono`).toBeGreaterThan(12);
  const box = (await menu.boundingBox())!;
  expect(box.x, `${tag}: menú fuera a la izquierda`).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width, `${tag}: menú fuera a la derecha`).toBeLessThanOrEqual(vp.width + 1);
  expect(box.y + box.height, `${tag}: menú fuera abajo`).toBeLessThanOrEqual(vp.height + 1);
  await items.nth(1).hover();
  const after = (await menu.boundingBox())!;
  for (const k of ['x', 'y', 'width', 'height'] as const) expect(Math.abs(after[k] - box[k]), `${tag}: ${k}`).toBeLessThan(0.5);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), `${tag}: scroll de costado`).toBe(true);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/msg-menu-${tag}.png`, animations: 'disabled' });
  await page.keyboard.press('Escape');
  await expect(menu).toBeHidden();
}

/** Cada aspecto a los dos anchos, alternando claro y oscuro. */
async function eachLook(page: Page, baseURL: string, run: (tag: string) => Promise<void>) {
  try {
    for (const [i, look] of LOOKS.entries()) {
      expect((await page.request.put('/api/profile/look', { data: { look } })).ok()).toBe(true);
      for (const [j, width] of [1280, 390].entries()) {
        const theme = (i + j) % 2 === 0 ? 'light' : 'dark';
        await test.step(`${look} ${theme} ${width}`, async () => {
          await page.context().addCookies([{ name: 'zs_theme', value: theme, url: baseURL }]);
          await page.setViewportSize({ width, height: width < 500 ? 844 : 800 });
          await run(`${look}-${theme}-${width}`);
          await expect(page.locator('html')).toHaveAttribute('data-look', look);
        });
      }
    }
  } finally {
    await page.request.put('/api/profile/look', { data: { look: 'current' } });
  }
}

test('Lines: el menú del mensaje con un ícono en cada opción', async ({ page, request, baseURL }) => {
  const created = await request.post('/api/groups/numbers', { data: { provider: 'fake', name: `Iconos ${uid()}` } });
  expect(created.ok()).toBe(true);
  const { id: numberId } = (await created.json()) as { id: string };
  try {
    await request.post(`/api/groups/numbers/${numberId}/connect`, { data: { action: 'connect' } });
    await expect.poll(async () => ((await (await request.get(`/api/groups/numbers/${numberId}/connect`)).json()) as { status: string }).status, { timeout: 30_000 }).toBe('connected');
    const { webhookUrl } = (await (await request.get(`/api/groups/numbers/${numberId}`)).json()) as { webhookUrl: string };
    const p = phone();
    const jid = `${p}@s.whatsapp.net`;
    const res = await request.post(new URL(webhookUrl).pathname, { data: { events: [msg(jid, p, `Iconos Lines ${uid()}`, 'hola, ¿me pasás el presupuesto?')] } });
    expect(res.ok(), await res.text()).toBe(true);
    const chatId = String((await sql('SELECT id FROM groups_chats WHERE number_id = ? AND provider_chat_id = ?', [numberId, jid]))[0].id);

    await page.goto(`/en/app/lines/inbox/${chatId}`, { waitUntil: 'networkidle' });
    const field = page.locator('textarea.wa-input:visible');
    await expect(field).toBeVisible({ timeout: 90_000 });
    await sendOwn(field, page.locator('.gr-msg-out .wa-ticks').first());

    await eachLook(page, baseURL!, async (tag) => {
      await page.goto(`/en/app/lines/inbox/${chatId}`, { waitUntil: 'domcontentloaded' });
      await expect(page.locator('textarea.wa-input:visible')).toBeVisible({ timeout: 90_000 });
      await checkMessageMenu(page, page.locator('.gr-msg-in:visible').last(), `lines-${tag}-in`, ['reply', 'react', 'copy', 'report', 'delete', 'select']);
      await checkMessageMenu(page, page.locator('.gr-msg-out:visible').last(), `lines-${tag}-out`, ['info', 'reply', 'copy', 'select']);
    });
  } finally {
    await request.delete(`/api/groups/numbers/${numberId}`).catch(() => null);
  }
});

test('Inbox: el menú del mensaje con un ícono en cada opción', async ({ page, request, baseURL }) => {
  await request.post('/api/inbox/whatsapp', waLinkIp());
  await expect.poll(async () => ((await (await request.get('/api/inbox/whatsapp')).json()) as { state: { status: string } }).state.status, { timeout: 30_000 }).toBe('connected');
  const [acc] = await sql("SELECT a.id, a.webhook_secret FROM inbox_accounts a JOIN users u ON u.id = a.owner_id WHERE a.kind = 'whatsapp' AND u.email = ?", [email]);
  const p = phone();
  const jid = `${p}@s.whatsapp.net`;
  const res = await request.post(`/api/inbox/webhook/${String(acc.id)}/${String(acc.webhook_secret)}`, { data: { events: [msg(jid, p, `Iconos Inbox ${uid()}`, 'buenas, ¿tienen stock?')] } });
  expect(res.ok(), await res.text()).toBe(true);
  const threadId = String((await sql('SELECT id FROM inbox_threads WHERE account_id = ? AND external_id = ?', [String(acc.id), jid]))[0].id);

  const thread = page.locator('.ib-wa-thread');
  const field = thread.locator('.wa-composer textarea').first();
  await page.goto(`/en/app/inbox?t=${threadId}`, { waitUntil: 'networkidle' });
  await expect(field).toBeVisible({ timeout: 90_000 });
  await sendOwn(field, thread.locator('.gr-msg-out .wa-ticks').first());

  await eachLook(page, baseURL!, async (tag) => {
    await page.goto(`/en/app/inbox?t=${threadId}`, { waitUntil: 'networkidle' });
    await expect(field).toBeVisible({ timeout: 90_000 });
    await checkMessageMenu(page, thread.locator('.gr-msg-in').last(), `inbox-${tag}-in`, ['reply', 'react', 'copy', 'report', 'delete', 'select']);
    await checkMessageMenu(page, thread.locator('.gr-msg-out').last(), `inbox-${tag}-out`, ['info', 'reply', 'copy', 'select']);
  });
});
