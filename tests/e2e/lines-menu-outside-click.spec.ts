import { expect, test, type Locator, type Page } from '@playwright/test';
import { e2eDb } from './helpers/db';
import { ownWorkspace } from './helpers/own-workspace';
import { waLinkIp } from './helpers/wa-link';

/**
 * Como en WhatsApp Web, con un menú abierto (el ⋯ del chat o el + de adjuntar) un clic afuera solo cierra el menú:
 * no abre lo que había abajo. Antes el mismo clic que cerraba el ⋯ abría la ficha de quien escribió si caía sobre su
 * foto. El clic siguiente sí la abre. En Lines y en Inbox, a 1280 en claro y a 390 en oscuro con Retro. Con el
 * WhatsApp falso; nombres y textos inventados. Por rol, testid y clase, nunca por el texto visible.
 */

test.describe.configure({ timeout: 300_000 });

const email = ownWorkspace('menu-outside');
const uid = () => Math.random().toString(36).slice(2, 8);
const phone = () => `54911${Math.floor(1_000_000 + Math.random() * 8_999_999)}`;
const groupJid = () => `1203630${Math.floor(1_000_000_000 + Math.random() * 8_999_999_999)}@g.us`;

async function sql(statement: string, args: string[] = []): Promise<Array<Record<string, unknown>>> {
  const db = e2eDb();
  try {
    return (await db.execute({ sql: statement, args })).rows as unknown as Array<Record<string, unknown>>;
  } finally {
    db.close();
  }
}

const groupMsg = (jid: string, p: string, name: string, body: string) => ({
  type: 'message',
  chatId: jid,
  isGroup: true,
  fromMe: false,
  senderPhone: p,
  senderName: name,
  providerMessageId: `mo-${uid()}`,
  body,
  timestamp: new Date().toISOString(),
});

const VIEWS = [
  { look: 'current', theme: 'light', width: 1280 },
  { look: 'retro', theme: 'dark', width: 390 },
] as const;

async function eachView(page: Page, baseURL: string, run: (tag: string) => Promise<void>) {
  try {
    for (const v of VIEWS) {
      expect((await page.request.put('/api/profile/look', { data: { look: v.look } })).ok()).toBe(true);
      await test.step(`${v.look} ${v.theme} ${v.width}`, async () => {
        await page.context().addCookies([{ name: 'zs_theme', value: v.theme, url: baseURL }]);
        await page.setViewportSize({ width: v.width, height: v.width < 500 ? 844 : 800 });
        await run(`${v.look}-${v.theme}-${v.width}`);
      });
    }
  } finally {
    await page.request.put('/api/profile/look', { data: { look: 'current' } });
  }
}

/** Abre un menú, hace clic en la foto de quien escribió y mira que solo se cerró el menú; el clic siguiente abre la ficha. */
async function outsideClickOnlyCloses(page: Page, opener: Locator, avatar: Locator, tag: string) {
  const menu = page.getByRole('menu');
  const sheet = page.getByTestId('wa-contact-sheet');
  // Recién cargada, el primer clic puede llegar antes de que el botón esté listo: se repite hasta ver el menú.
  await expect(async () => {
    if (!(await menu.isVisible())) await opener.click();
    await expect(menu, `${tag}: el menú abre`).toBeVisible({ timeout: 3_000 });
  }).toPass({ timeout: 30_000 });
  await avatar.click();
  await expect(menu, `${tag}: el clic afuera cierra el menú`).toBeHidden();
  await expect(sheet, `${tag}: el clic que cerró el menú no abre la ficha`).toBeHidden();
  await avatar.click();
  await expect(sheet, `${tag}: el clic siguiente abre la ficha`).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(sheet).toBeHidden();
}

test('Lines: el clic afuera de un menú solo lo cierra', async ({ page, request, baseURL }) => {
  const created = await request.post('/api/groups/numbers', { data: { provider: 'fake', name: `Menu ${uid()}` } });
  expect(created.ok()).toBe(true);
  const { id: numberId } = (await created.json()) as { id: string };
  try {
    await request.post(`/api/groups/numbers/${numberId}/connect`, { data: { action: 'connect' } });
    await expect.poll(async () => ((await (await request.get(`/api/groups/numbers/${numberId}/connect`)).json()) as { status: string }).status, { timeout: 30_000 }).toBe('connected');
    const { webhookUrl } = (await (await request.get(`/api/groups/numbers/${numberId}`)).json()) as { webhookUrl: string };
    const jid = groupJid();
    const res = await request.post(new URL(webhookUrl).pathname, { data: { events: [groupMsg(jid, phone(), `Persona ${uid()}`, '¿alguien tiene el informe del mes?')] } });
    expect(res.ok(), await res.text()).toBe(true);
    const chatId = String((await sql('SELECT id FROM groups_chats WHERE number_id = ? AND provider_chat_id = ?', [numberId, jid]))[0].id);

    await eachView(page, baseURL!, async (tag) => {
      await page.goto(`/en/app/lines/inbox/${chatId}`, { waitUntil: 'domcontentloaded' });
      await expect(page.locator('textarea.wa-input:visible')).toBeVisible({ timeout: 90_000 });
      const avatar = page.getByTestId('wa-sender-avatar').filter({ visible: true }).first();
      await expect(avatar).toBeVisible();
      const more = page.locator('.wa-head').getByRole('button', { name: 'More chat actions', exact: true });
      await outsideClickOnlyCloses(page, more, avatar, `lines-${tag} ⋯`);
      await outsideClickOnlyCloses(page, page.locator('.wa-attach:visible').first(), avatar, `lines-${tag} adjuntar`);
    });
  } finally {
    await request.delete(`/api/groups/numbers/${numberId}`).catch(() => null);
  }
});

test('Inbox: el clic afuera de un menú solo lo cierra', async ({ page, request, baseURL }) => {
  await request.post('/api/inbox/whatsapp', waLinkIp());
  await expect.poll(async () => ((await (await request.get('/api/inbox/whatsapp')).json()) as { state: { status: string } }).state.status, { timeout: 30_000 }).toBe('connected');
  const [acc] = await sql("SELECT a.id, a.webhook_secret FROM inbox_accounts a JOIN users u ON u.id = a.owner_id WHERE a.kind = 'whatsapp' AND u.email = ?", [email]);
  const jid = groupJid();
  const res = await request.post(`/api/inbox/webhook/${String(acc.id)}/${String(acc.webhook_secret)}`, { data: { events: [groupMsg(jid, phone(), `Persona ${uid()}`, '¿alguien tiene el informe del mes?')] } });
  expect(res.ok(), await res.text()).toBe(true);
  const threadId = String((await sql('SELECT id FROM inbox_threads WHERE account_id = ? AND external_id = ?', [String(acc.id), jid]))[0].id);

  await eachView(page, baseURL!, async (tag) => {
    const thread = page.locator('.ib-wa-thread');
    await page.goto(`/en/app/inbox?t=${threadId}`, { waitUntil: 'domcontentloaded' });
    await expect(thread.locator('.wa-composer textarea').first()).toBeVisible({ timeout: 90_000 });
    const avatar = thread.getByTestId('wa-sender-avatar').filter({ visible: true }).first();
    await expect(avatar).toBeVisible();
    const more = thread.locator('.wa-head').getByRole('button', { name: 'More actions', exact: true });
    await outsideClickOnlyCloses(page, more, avatar, `inbox-${tag} ⋯`);
    await outsideClickOnlyCloses(page, thread.locator('.wa-attach:visible').first(), avatar, `inbox-${tag} adjuntar`);
  });
});
