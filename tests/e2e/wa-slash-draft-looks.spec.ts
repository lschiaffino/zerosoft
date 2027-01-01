import { expect, test, type Locator, type Page } from '@playwright/test';
import { e2eDb } from './helpers/db';
import { switchLook } from './helpers/look';
import { ownWorkspace } from './helpers/own-workspace';
import { waLinkIp } from './helpers/wa-link';

/**
 * El menú "/" y el campo con un borrador largo, en Lines y en Inbox, en los cinco aspectos (Ajustes › Apariencia),
 * claro y oscuro, a 1280 y a 390. El menú entra entero en la ventana, pasar el mouse no lo mueve, Esc lo cierra
 * dejando el texto y el clic afuera también. El campo con varias líneas crece sin salirse de la ventana ni empujar
 * nada de costado. Con el WhatsApp falso; nombres y textos inventados. Por rol, testid y data-cmd.
 */

test.describe.configure({ timeout: 480_000 });

// Un workspace propio: la prueba cambia el aspecto de la cuenta.
const email = ownWorkspace('wa-slash-draft-looks');
const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;
// En CI las capturas van a e2e-results/shots, que se sube como artifact (e2e-results-<parte>) para la QA visual.
const SHOTS = process.env.E2E_SHOTS_DIR ?? (process.env.CI ? 'e2e-results/shots' : '');
const uid = () => Math.random().toString(36).slice(2, 8);
const phone = () => `54911${Math.floor(1_000_000 + Math.random() * 8_999_999)}`;
const DRAFT = ['Hola, te paso lo que hablamos por teléfono con los detalles del pedido.', 'Entrega el jueves por la mañana.', 'Factura a nombre de la empresa.', 'Cualquier cosa me avisás.'].join('\n');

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
  providerMessageId: `sd-${uid()}`,
  body,
  timestamp: new Date().toISOString(),
});

const noSideScroll = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);

async function settled(el: Locator) {
  await el.evaluate((node) => Promise.all(node.getAnimations({ subtree: true }).map((a) => a.finished)));
}

/** "/" abre el menú entero en la ventana; hover estable; Esc lo cierra con el texto; el clic afuera también. */
async function checkSlash(page: Page, field: Locator, shot: string) {
  const vp = page.viewportSize()!;
  const menu = page.getByTestId('slash-menu');
  await field.click();
  await field.fill('');
  await field.pressSequentially('/');
  await expect(menu).toBeVisible();
  await expect(menu.locator('[data-testid="slash-item"][data-cmd]').first()).toBeVisible();
  await settled(menu);
  const box = (await menu.boundingBox())!;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.y).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(vp.width + 1);
  expect(box.y + box.height).toBeLessThanOrEqual(vp.height + 1);
  expect(await noSideScroll(page)).toBe(true);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/wa-slash-${shot}.png`, animations: 'disabled' });
  // Pasar el mouse por una fila no mueve ni agranda el menú.
  await menu.getByTestId('slash-item').nth(1).hover();
  const after = (await menu.boundingBox())!;
  for (const k of ['x', 'y', 'width', 'height'] as const) expect(Math.abs(after[k] - box[k]), k).toBeLessThan(0.5);
  // Esc cierra y deja el texto; el foco sigue en el campo.
  await field.press('Escape');
  await expect(menu).toHaveCount(0);
  await expect(field).toHaveValue('/');
  await expect(field).toBeFocused();
  // Otra "/" lo abre de nuevo; un clic afuera (en los mensajes, arriba del menú) lo cierra. Solo si queda lugar
  // libre arriba: en el teléfono el menú llega casi a la cabecera, y ahí un clic haría lo suyo.
  await field.fill('');
  if (box.y > 200) {
    await field.pressSequentially('/');
    await expect(menu).toBeVisible();
    const fbox = (await field.boundingBox())!;
    await page.mouse.click(fbox.x + 10, box.y - 40);
    await expect(menu).toHaveCount(0);
    await field.fill('');
  }
}

/** Un borrador de varias líneas: el campo crece, entra en la ventana y nada se corre de costado. */
async function checkDraft(page: Page, field: Locator, shot: string) {
  const vp = page.viewportSize()!;
  await field.click();
  await field.fill(DRAFT);
  await expect(field).toHaveValue(DRAFT);
  const box = (await field.boundingBox())!;
  expect(box.height).toBeGreaterThan(40);
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(vp.width + 1);
  expect(box.y + box.height).toBeLessThanOrEqual(vp.height + 1);
  expect(await noSideScroll(page)).toBe(true);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/wa-draft-${shot}.png`, animations: 'disabled' });
  await field.fill('');
}

/** Cada aspecto en los dos anchos, alternando claro y oscuro. */
async function eachLook(page: Page, baseURL: string, run: (tag: string) => Promise<void>) {
  try {
    for (const [i, look] of LOOKS.entries()) {
      // Con la página en blanco: si la app queda abierta, se recarga sola al cambiar el aspecto y corta el goto que
      // sigue con net::ERR_ABORTED (PR #2124, como en tests/e2e/helpers/look.ts).
      await switchLook(page, look);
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

test('Lines: menú "/" y borrador largo en los cinco aspectos', async ({ page, request, baseURL }) => {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));
  const created = await request.post('/api/groups/numbers', { data: { provider: 'fake', name: `Slash ${uid()}` } });
  expect(created.ok()).toBe(true);
  const { id: numberId } = (await created.json()) as { id: string };
  await request.post(`/api/groups/numbers/${numberId}/connect`, { data: { action: 'connect' } });
  await expect.poll(async () => ((await (await request.get(`/api/groups/numbers/${numberId}/connect`)).json()) as { status: string }).status, { timeout: 30_000 }).toBe('connected');
  const { webhookUrl } = (await (await request.get(`/api/groups/numbers/${numberId}`)).json()) as { webhookUrl: string };
  const p = phone();
  const jid = `${p}@s.whatsapp.net`;
  const res = await request.post(new URL(webhookUrl).pathname, { data: { events: [msg(jid, p, `Slash Prueba con un nombre largo ${uid()}`, 'hola, ¿me pasás el presupuesto?')] } });
  expect(res.ok(), await res.text()).toBe(true);
  const chatId = String((await sql('SELECT id FROM groups_chats WHERE number_id = ? AND provider_chat_id = ?', [numberId, jid]))[0].id);

  await eachLook(page, baseURL!, async (tag) => {
    await page.goto(`/en/app/lines/inbox/${chatId}`, { waitUntil: 'networkidle' });
    const field = page.locator('textarea.wa-input');
    await expect(field).toBeVisible({ timeout: 90_000 });
    await checkSlash(page, field, `lines-${tag}`);
    await checkDraft(page, field, `lines-${tag}`);
  });
  expect(errors, errors.join('\n')).toEqual([]);
});

test('Inbox: menú "/" y borrador largo en los cinco aspectos', async ({ page, request, baseURL }) => {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));
  await request.post('/api/inbox/whatsapp', waLinkIp());
  await expect.poll(async () => ((await (await request.get('/api/inbox/whatsapp')).json()) as { state: { status: string } }).state.status, { timeout: 30_000 }).toBe('connected');
  const [acc] = await sql("SELECT a.id, a.webhook_secret FROM inbox_accounts a JOIN users u ON u.id = a.owner_id WHERE a.kind = 'whatsapp' AND u.email = ?", [email]);
  const p = phone();
  const jid = `${p}@s.whatsapp.net`;
  const res = await request.post(`/api/inbox/webhook/${String(acc.id)}/${String(acc.webhook_secret)}`, { data: { events: [msg(jid, p, `Slash Inbox con un nombre largo ${uid()}`, 'buenas, ¿tienen stock?')] } });
  expect(res.ok(), await res.text()).toBe(true);
  const [thread] = await sql('SELECT id FROM inbox_threads WHERE account_id = ? AND external_id = ?', [String(acc.id), jid]);
  const threadId = String(thread.id);

  await eachLook(page, baseURL!, async (tag) => {
    await page.goto(`/en/app/inbox?t=${threadId}`, { waitUntil: 'networkidle' });
    const field = page.locator('.ib-wa-thread').getByRole('textbox', { name: 'Message' });
    await expect(field).toBeVisible({ timeout: 90_000 });
    await checkSlash(page, field, `inbox-${tag}`);
    await checkDraft(page, field, `inbox-${tag}`);
  });
  expect(errors, errors.join('\n')).toEqual([]);
});
