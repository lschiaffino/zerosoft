import { expect, test, type Locator, type Page } from '@playwright/test';
import { e2eDb } from './helpers/db';
import { ownWorkspace } from './helpers/own-workspace';
import { waLinkIp } from './helpers/wa-link';

/**
 * El ⋯ de la cabecera del chat, con "Copiar link al chat" y "Exportar chat", en Lines y en Inbox, en los cinco
 * aspectos (Ajustes › Apariencia), claro y oscuro, a 1280 y a 390: el menú entra entero en la ventana, pasar el
 * mouse no lo mueve, Esc lo cierra y devuelve el foco al ⋯, el clic afuera lo cierra, y nada hace scroll de
 * costado; si no entra entero, se nota que sigue (checkScrollCue). Con el WhatsApp falso; nombres y textos inventados. Por rol, data-key y testid.
 */

test.describe.configure({ timeout: 480_000 });

// Un workspace propio: la prueba cambia el aspecto de la cuenta.
const email = ownWorkspace('wa-menus-looks');
const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;
// En CI las capturas van a e2e-results/shots, que se sube como artifact (e2e-results-<parte>) para la QA visual.
const SHOTS = process.env.E2E_SHOTS_DIR ?? (process.env.CI ? 'e2e-results/shots' : '');
const uid = () => Math.random().toString(36).slice(2, 8);
const phone = () => `54911${Math.floor(1_000_000 + Math.random() * 8_999_999)}`;

async function sql(statement: string, args: string[] = []): Promise<Array<Record<string, unknown>>> {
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
  providerMessageId: `ml-${uid()}`,
  body,
  timestamp: new Date().toISOString(),
});

/**
 * Abre el ⋯. Un clic antes de que la cabecera termine de hidratar se perdía (CI de main 2026-12-24, Lines a 390): si
 * el menú no aparece, se vuelve a tocar; con el menú ya abierto no se toca, así no se cierra.
 */
async function openMenu(head: Locator, menu: Locator) {
  await expect(async () => {
    if (!(await menu.isVisible())) await head.click();
    await expect(menu).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 20_000 });
}

/**
 * Si el menú no entra entero y se corre por dentro (el ⋯ de Inbox a 390 px), se nota: el corte cae a mitad de un ítem
 * (no justo en el borde de uno, que parecía el final), lleva data-more="below" (el velo que se esfuma abajo) y, al
 * correrlo hasta el final, el último ítem queda entero dentro del menú y de la ventana. Sin scroll, sin data-more.
 */
async function checkScrollCue(page: Page, menu: Locator, shot: string) {
  const state = await menu.evaluate((el) => {
    const r = el.getBoundingClientRect();
    const items = [...el.querySelectorAll('[role="menuitem"]')].map((it) => it.getBoundingClientRect());
    const cut = items.find((b) => b.bottom > r.bottom + 0.5);
    return { overflow: el.scrollHeight > el.clientHeight + 1, cutShown: cut ? (r.bottom - cut.top) / cut.height : null };
  });
  if (!state.overflow) {
    await expect(menu).not.toHaveAttribute('data-more', /.+/);
    return;
  }
  await expect(menu).toHaveAttribute('data-more', 'below');
  // Asoma entre un cuarto y tres cuartos del ítem cortado.
  expect(state.cutShown, `ítem cortado en ${shot}`).not.toBeNull();
  expect(state.cutShown!).toBeGreaterThan(0.25);
  expect(state.cutShown!).toBeLessThan(0.75);
  await menu.evaluate((el) => el.scrollTo({ top: el.scrollHeight }));
  await expect(menu).toHaveAttribute('data-more', 'above');
  const vp = page.viewportSize()!;
  const last = (await menu.getByRole('menuitem').last().boundingBox())!;
  const box = (await menu.boundingBox())!;
  expect(last.y + last.height).toBeLessThanOrEqual(box.y + box.height + 1);
  expect(last.y + last.height).toBeLessThanOrEqual(vp.height + 1);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/wa-menus-${shot}-end.png`, animations: 'disabled' });
  await menu.evaluate((el) => el.scrollTo({ top: 0 }));
  await expect(menu).toHaveAttribute('data-more', 'below');
}

/** Abre el ⋯ y revisa el menú: entero en la ventana, con los dos ítems nuevos, hover estable, Esc y clic afuera. */
async function checkHeadMenu(page: Page, head: Locator, shot: string) {
  const vp = page.viewportSize()!;
  const menu = page.getByRole('menu');
  await openMenu(head, menu);
  await expect(menu.locator('[role="menuitem"][data-key="copyLink"]')).toHaveCount(1);
  await expect(menu.locator('[role="menuitem"][data-key="export"]')).toHaveCount(1);
  // Ubicado (primero se dibuja fuera de la pantalla para medirlo) y entero dentro de la ventana.
  await expect.poll(async () => (await menu.boundingBox())?.y ?? -1).toBeGreaterThanOrEqual(0);
  // Medir con la animación de apertura terminada: a mitad de camino la caja mide fracciones de píxel menos.
  await menu.evaluate((el) => Promise.all(el.getAnimations({ subtree: true }).map((a) => a.finished)));
  const box = (await menu.boundingBox())!;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(vp.width + 1);
  expect(box.y + box.height).toBeLessThanOrEqual(vp.height + 1);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/wa-menus-${shot}.png`, animations: 'disabled' });
  await checkScrollCue(page, menu, shot);
  // Pasar el mouse por un ítem no mueve ni agranda el menú.
  await menu.getByRole('menuitem').nth(1).hover();
  const after = (await menu.boundingBox())!;
  for (const k of ['x', 'y', 'width', 'height'] as const) expect(Math.abs(after[k] - box[k]), k).toBeLessThan(0.5);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  // Esc cierra y devuelve el foco al ⋯.
  await page.keyboard.press('Escape');
  await expect(menu).toBeHidden();
  await expect(head).toBeFocused();
  // Clic afuera (en la computadora: en el teléfono, afuera del menú hay otros botones que harían lo suyo).
  if (vp.width >= 1000) {
    await openMenu(head, menu);
    // A la izquierda del menú, sobre los mensajes.
    await page.mouse.click(Math.max(5, box.x - 60), box.y + Math.min(box.height, 300) / 2);
    await expect(menu).toBeHidden();
  }
}

/** Cada aspecto en los dos temas y cada ancho en los dos temas, alternando. */
async function eachLook(page: Page, baseURL: string, run: (tag: string) => Promise<void>) {
  try {
    for (const [i, look] of LOOKS.entries()) {
      // Fuera de la app antes de cambiar el aspecto: la página abierta se entera, se recarga sola y cortaba el goto siguiente.
      await page.goto('about:blank');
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

test('Lines: el ⋯ del chat en los cinco aspectos', async ({ page, request, baseURL }) => {
  const created = await request.post('/api/groups/numbers', { data: { provider: 'fake', name: `Menu ${uid()}` } });
  expect(created.ok()).toBe(true);
  const { id: numberId } = (await created.json()) as { id: string };
  await request.post(`/api/groups/numbers/${numberId}/connect`, { data: { action: 'connect' } });
  await expect.poll(async () => ((await (await request.get(`/api/groups/numbers/${numberId}/connect`)).json()) as { status: string }).status, { timeout: 30_000 }).toBe('connected');
  const { webhookUrl } = (await (await request.get(`/api/groups/numbers/${numberId}`)).json()) as { webhookUrl: string };
  const p = phone();
  const jid = `${p}@s.whatsapp.net`;
  const res = await request.post(new URL(webhookUrl).pathname, { data: { events: [msg(jid, p, `Menu Prueba con un nombre largo ${uid()}`, 'hola, ¿me pasás el presupuesto?')] } });
  expect(res.ok(), await res.text()).toBe(true);
  const chatId = String((await sql('SELECT id FROM groups_chats WHERE number_id = ? AND provider_chat_id = ?', [numberId, jid]))[0].id);

  await eachLook(page, baseURL!, async (tag) => {
    await page.goto(`/en/app/lines/inbox/${chatId}`, { waitUntil: 'networkidle' });
    const head = page.locator('.wa-head').getByRole('button', { name: 'More chat actions', exact: true });
    await expect(head).toBeVisible({ timeout: 90_000 });
    await checkHeadMenu(page, head, `lines-${tag}`);
  });
});

test('Inbox: el ⋯ del chat en los cinco aspectos', async ({ page, request, baseURL }) => {
  await request.post('/api/inbox/whatsapp', waLinkIp());
  await expect.poll(async () => ((await (await request.get('/api/inbox/whatsapp')).json()) as { state: { status: string } }).state.status, { timeout: 30_000 }).toBe('connected');
  const [acc] = await sql("SELECT a.id, a.webhook_secret FROM inbox_accounts a JOIN users u ON u.id = a.owner_id WHERE a.kind = 'whatsapp' AND u.email = ?", [email]);
  const p = phone();
  const jid = `${p}@s.whatsapp.net`;
  const res = await request.post(`/api/inbox/webhook/${String(acc.id)}/${String(acc.webhook_secret)}`, { data: { events: [msg(jid, p, `Menu Inbox con un nombre largo ${uid()}`, 'buenas, ¿tienen stock?')] } });
  expect(res.ok(), await res.text()).toBe(true);
  const [thread] = await sql('SELECT id FROM inbox_threads WHERE account_id = ? AND external_id = ?', [String(acc.id), jid]);
  const threadId = String(thread.id);

  await eachLook(page, baseURL!, async (tag) => {
    await page.goto(`/en/app/inbox?t=${threadId}`, { waitUntil: 'networkidle' });
    const head = page.locator('.ib-wa-thread .wa-head').getByRole('button', { name: 'More actions', exact: true });
    await expect(head).toBeVisible({ timeout: 90_000 });
    await checkHeadMenu(page, head, `inbox-${tag}`);
  });
});
