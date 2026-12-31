import { expect, test, type Page } from '@playwright/test';
import { e2eDb } from './helpers/db';
import { ownWorkspace } from './helpers/own-workspace';
import { waLinkIp } from './helpers/wa-link';

/**
 * El formato de WhatsApp (_cursiva_, *negrita*, ~tachado~) no corta un link en Lines ni en Inbox
 * (components/groups/wa/rich.ts): los ids de archivos llevan "-" y "_", y "-_ab3_-" se veía en cursiva y partía el
 * link en dos. El formato fuera del link sigue andando. Un nombre de archivo con "@" ("logo@2x.png") no es un link de
 * mail, y un mail de verdad en el mismo mensaje sí. WhatsApp falso; nombres inventados.
 */

test.describe.configure({ timeout: 300_000 });

const email = ownWorkspace('link-marks');
const SHOTS = process.env.E2E_SHOTS_DIR ?? (process.env.CI ? 'e2e-results/shots' : '');
const uid = () => Math.random().toString(36).slice(2, 8);
const phone = () => `54911${Math.floor(1_000_000 + Math.random() * 8_999_999)}`;
const DRIVE = 'https://drive.google.com/file/d/1Qx-_ab3_-Zt9/view';
const MAIL = 'design@example.com';
const BODY = `the file ${DRIVE} is *ready* as logo@2x.png, ask ${MAIL}`;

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
  providerMessageId: `lm-${uid()}`,
  body,
  // Un poco atrás: la vista previa del link no tapa el texto que se revisa.
  timestamp: new Date(Date.now() - 5_000).toISOString(),
});

/** El link entero y sin cursiva adentro, y la negrita de afuera; a 1280 y a 390, claro y oscuro. */
async function checkLinks(page: Page, baseURL: string, url: string, tag: string) {
  for (const [width, theme] of [[1280, 'light'], [390, 'dark']] as const) {
    await page.context().addCookies([{ name: 'zs_theme', value: theme, url: baseURL }]);
    await page.setViewportSize({ width, height: width < 500 ? 844 : 800 });
    await page.goto(url, { waitUntil: 'domcontentloaded' });
    const link = page.locator(`a[href="${DRIVE}"]`).last();
    await expect(link).toBeVisible({ timeout: 120_000 });
    await expect(link).toHaveText(DRIVE);
    await expect(link).toHaveAttribute('target', '_blank');
    // El texto del mensaje: sin cursiva, ni un link cortado en "1Qx-"; la negrita de afuera, sí.
    const text = page.getByText('the file', { exact: false }).last();
    await expect(page.locator('a[href="https://drive.google.com/file/d/1Qx-"]')).toHaveCount(0);
    await expect(page.locator('em', { hasText: 'ab3' })).toHaveCount(0);
    await expect(page.locator('strong', { hasText: /^ready$/ }).last()).toBeVisible();
    await expect(text).toBeVisible();
    await expect(page.getByText('logo@2x.png', { exact: false }).last()).toBeVisible();
    await expect(page.locator('a[href^="mailto:logo"]')).toHaveCount(0);
    await expect(page.locator(`a[href="mailto:${MAIL}"]`).last()).toHaveText(MAIL);
    const side = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(side, `${tag} ${width}: scroll de costado`).toBeLessThanOrEqual(0);
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/link-marks-${tag}-${theme}-${width}.png`, animations: 'disabled' });
  }
}

test('Lines: el formato no corta un link', async ({ page, request, baseURL }) => {
  const created = await request.post('/api/groups/numbers', { data: { provider: 'fake', name: `Marks ${uid()}` } });
  expect(created.ok()).toBe(true);
  const { id: numberId } = (await created.json()) as { id: string };
  try {
    await request.post(`/api/groups/numbers/${numberId}/connect`, { data: { action: 'connect' } });
    await expect.poll(async () => ((await (await request.get(`/api/groups/numbers/${numberId}/connect`)).json()) as { status: string }).status, { timeout: 30_000 }).toBe('connected');
    const { webhookUrl } = (await (await request.get(`/api/groups/numbers/${numberId}`)).json()) as { webhookUrl: string };
    const p = phone();
    const jid = `${p}@s.whatsapp.net`;
    const res = await request.post(new URL(webhookUrl).pathname, { data: { events: [msg(jid, p, `Marks Lines ${uid()}`, BODY)] } });
    expect(res.ok(), await res.text()).toBe(true);
    const chatId = String((await sql('SELECT id FROM groups_chats WHERE number_id = ? AND provider_chat_id = ?', [numberId, jid]))[0].id);
    await checkLinks(page, baseURL!, `/en/app/lines/inbox/${chatId}`, 'lines');
  } finally {
    await request.delete(`/api/groups/numbers/${numberId}`).catch(() => null);
  }
});

test('Inbox: el formato no corta un link', async ({ page, request, baseURL }) => {
  await request.post('/api/inbox/whatsapp', waLinkIp());
  await expect.poll(async () => ((await (await request.get('/api/inbox/whatsapp')).json()) as { state: { status: string } }).state.status, { timeout: 30_000 }).toBe('connected');
  const [acc] = await sql("SELECT a.id, a.webhook_secret FROM inbox_accounts a JOIN users u ON u.id = a.owner_id WHERE a.kind = 'whatsapp' AND u.email = ?", [email]);
  const p = phone();
  const jid = `${p}@s.whatsapp.net`;
  const res = await request.post(`/api/inbox/webhook/${String(acc.id)}/${String(acc.webhook_secret)}`, { data: { events: [msg(jid, p, `Marks Inbox ${uid()}`, BODY)] } });
  expect(res.ok(), await res.text()).toBe(true);
  const threadId = String((await sql('SELECT id FROM inbox_threads WHERE account_id = ? AND external_id = ?', [String(acc.id), jid]))[0].id);
  await checkLinks(page, baseURL!, `/en/app/inbox?t=${threadId}`, 'inbox');
});
