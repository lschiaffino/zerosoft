import { expect, test, type Page } from '@playwright/test';
import { e2eDb } from './helpers/db';
import { ownWorkspace } from './helpers/own-workspace';
import { waLinkIp } from './helpers/wa-link';

/**
 * Un teléfono escrito en un mensaje, como en WhatsApp Web (components/groups/wa/PhoneLink.tsx): se ve como un link
 * y un clic abre un menú con "Chatear con" y "Copiar número"; Esc lo cierra y devuelve el foco; "Chatear con" abre
 * el chat 1:1 de ese número en la misma línea (Lines) o cuenta (Inbox). El menú entra entero en la ventana en los
 * cinco aspectos, claro y oscuro, a 1280 y a 390. WhatsApp falso; números y nombres inventados. Por testid, rol y
 * clase del componente.
 */

test.describe.configure({ timeout: 900_000 });

const email = ownWorkspace('phone-links');
const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;
const SHOTS = process.env.E2E_SHOTS_DIR ?? (process.env.CI ? 'e2e-results/shots' : '');
const uid = () => Math.random().toString(36).slice(2, 8);
const phone = () => `54911${Math.floor(1_000_000 + Math.random() * 8_999_999)}`;
/** "+54 9 11 5555-0000" a partir de los dígitos, como lo escribe una persona. */
const written = (d: string) => `+${d.slice(0, 2)} ${d.slice(2, 3)} ${d.slice(3, 5)} ${d.slice(5, 9)}-${d.slice(9)}`;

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
  providerMessageId: `pl-${uid()}`,
  body,
  timestamp: new Date().toISOString(),
});

async function noSideScroll(page: Page, where: string) {
  const side = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(side, `${where}: scroll de costado`).toBeLessThanOrEqual(0);
}

/** Abre el menú del teléfono del último mensaje recibido. */
async function openPhoneMenu(page: Page) {
  const link = page.locator('.gr-msg-in .wa-phone-link').last();
  const menu = page.getByRole('menu');
  await expect(link).toBeVisible({ timeout: 120_000 });
  // Recién cargada, la página puede no estar lista para el clic todavía: se vuelve a probar hasta ver el menú.
  await expect(async () => {
    if (!(await menu.isVisible())) await link.click();
    await expect(menu.getByTestId('menu-phoneChat')).toBeVisible({ timeout: 5_000 });
  }).toPass({ timeout: 60_000 });
  return { link, menu };
}

/** Abre el menú del teléfono, lo revisa (dos opciones, entero en la ventana) y lo cierra con Esc. */
async function menuRoundTrip(page: Page, tag: string) {
  const { link, menu } = await openPhoneMenu(page);
  await expect(menu.getByTestId('menu-phoneCopy')).toBeVisible();
  const box = (await menu.boundingBox())!;
  const vw = page.viewportSize()!.width;
  expect(box.x, `${tag} menú fuera por la izquierda`).toBeGreaterThanOrEqual(-1);
  expect(box.x + box.width, `${tag} menú fuera por la derecha`).toBeLessThanOrEqual(vw + 1);
  await noSideScroll(page, `${tag} menú`);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/phone-links-${tag}.png`, animations: 'disabled' });
  await page.keyboard.press('Escape');
  await expect(menu).toBeHidden();
  await expect(link).toBeFocused();
}

async function eachLook(page: Page, baseURL: string, run: (tag: string) => Promise<void>) {
  try {
    for (const [i, look] of LOOKS.entries()) {
      // Fuera de la app antes de cambiar el aspecto: una página abierta que se entera del cambio se recarga sola y
      // cortaba la navegación siguiente (net::ERR_ABORTED en Inbox).
      await page.goto('about:blank');
      expect((await page.request.put('/api/profile/look', { data: { look } })).ok()).toBe(true);
      for (const [j, width] of [1280, 390].entries()) {
        const theme = (i + j) % 2 === 0 ? 'light' : 'dark';
        await test.step(`${look} ${theme} ${width}`, async () => {
          await page.context().addCookies([{ name: 'zs_theme', value: theme, url: baseURL }]);
          await page.setViewportSize({ width, height: width < 500 ? 844 : 800 });
          await run(`${look}-${theme}-${width}`);
        });
      }
    }
  } finally {
    await page.goto('about:blank');
    await page.request.put('/api/profile/look', { data: { look: 'current' } });
    await page.setViewportSize({ width: 1280, height: 800 });
  }
}

test('Lines: un teléfono en un mensaje abre su chat desde el menú', async ({ page, request, baseURL }) => {
  const created = await request.post('/api/groups/numbers', { data: { provider: 'fake', name: `Phones ${uid()}` } });
  expect(created.ok()).toBe(true);
  const { id: numberId } = (await created.json()) as { id: string };
  try {
    await request.post(`/api/groups/numbers/${numberId}/connect`, { data: { action: 'connect' } });
    await expect.poll(async () => ((await (await request.get(`/api/groups/numbers/${numberId}/connect`)).json()) as { status: string }).status, { timeout: 30_000 }).toBe('connected');
    const { webhookUrl } = (await (await request.get(`/api/groups/numbers/${numberId}`)).json()) as { webhookUrl: string };
    const p = phone();
    const other = phone();
    const jid = `${p}@s.whatsapp.net`;
    const res = await request.post(new URL(webhookUrl).pathname, { data: { events: [msg(jid, p, `Phones Lines ${uid()}`, `te paso el de mi socia: ${written(other)}, escribile`)] } });
    expect(res.ok(), await res.text()).toBe(true);
    const chatId = String((await sql('SELECT id FROM groups_chats WHERE number_id = ? AND provider_chat_id = ?', [numberId, jid]))[0].id);

    await eachLook(page, baseURL!, async (tag) => {
      await page.goto(`/en/app/lines/inbox/${chatId}`, { waitUntil: 'domcontentloaded' });
      await menuRoundTrip(page, `lines-${tag}`);
    });

    // Chatear con: el chat 1:1 de ese número, en la misma línea.
    await page.goto(`/en/app/lines/inbox/${chatId}`, { waitUntil: 'domcontentloaded' });
    await openPhoneMenu(page);
    await page.getByRole('menu').getByTestId('menu-phoneChat').click();
    await expect(page).not.toHaveURL(new RegExp(`/lines/inbox/${chatId}(\\?|$)`), { timeout: 60_000 });
    const opened = /\/lines\/inbox\/([^/?#]+)/.exec(page.url())?.[1] ?? '';
    const [row] = await sql('SELECT number_id, provider_chat_id FROM groups_chats WHERE id = ?', [opened]);
    expect(String(row?.number_id)).toBe(numberId);
    expect(String(row?.provider_chat_id)).toContain(other);
  } finally {
    await request.delete(`/api/groups/numbers/${numberId}`).catch(() => null);
  }
});

test('Inbox: un teléfono en un mensaje abre su chat desde el menú', async ({ page, request, baseURL }) => {
  await request.post('/api/inbox/whatsapp', waLinkIp());
  await expect.poll(async () => ((await (await request.get('/api/inbox/whatsapp')).json()) as { state: { status: string } }).state.status, { timeout: 30_000 }).toBe('connected');
  const [acc] = await sql("SELECT a.id, a.webhook_secret FROM inbox_accounts a JOIN users u ON u.id = a.owner_id WHERE a.kind = 'whatsapp' AND u.email = ?", [email]);
  const p = phone();
  const other = phone();
  const jid = `${p}@s.whatsapp.net`;
  const res = await request.post(`/api/inbox/webhook/${String(acc.id)}/${String(acc.webhook_secret)}`, { data: { events: [msg(jid, p, `Phones Inbox ${uid()}`, `anotá: ${written(other)}`)] } });
  expect(res.ok(), await res.text()).toBe(true);
  const threadId = String((await sql('SELECT id FROM inbox_threads WHERE account_id = ? AND external_id = ?', [String(acc.id), jid]))[0].id);

  await eachLook(page, baseURL!, async (tag) => {
    await page.goto(`/en/app/inbox?t=${threadId}`, { waitUntil: 'domcontentloaded' });
    await menuRoundTrip(page, `inbox-${tag}`);
  });

  // Chatear con: el chat 1:1 de ese número, en la misma cuenta.
  await page.goto(`/en/app/inbox?t=${threadId}`, { waitUntil: 'domcontentloaded' });
  await openPhoneMenu(page);
  await page.getByRole('menu').getByTestId('menu-phoneChat').click();
  await expect.poll(async () => (await sql('SELECT id FROM inbox_threads WHERE account_id = ? AND external_id LIKE ?', [String(acc.id), `${other}%`])).length, { timeout: 60_000 }).toBe(1);
  const [made] = await sql('SELECT id FROM inbox_threads WHERE account_id = ? AND external_id LIKE ?', [String(acc.id), `${other}%`]);
  await expect(page.locator(`.ib-wa-thread`)).toBeVisible();
  await expect.poll(() => new URL(page.url()).searchParams.get('t'), { timeout: 30_000 }).toBe(String(made.id));
});
