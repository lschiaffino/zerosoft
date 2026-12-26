import { expect, test, type APIRequestContext } from '@playwright/test';
import { e2eDb } from './helpers/db';
import { ownWorkspace } from './helpers/own-workspace';
import { waLinkIp } from './helpers/wa-link';
import { ensureDetailsTab } from './helpers/details-tab';

/**
 * Inbox: los grupos en común de un 1:1 ya no se buscan al abrir el chat (recorrían la info de cada grupo de la
 * cuenta): el panel de info los pide aparte y los muestra igual. A 1280 y 390. Nombres y números inventados.
 */

test.describe.configure({ timeout: 300_000 });

ownWorkspace('inbox-common-groups');

const uid = () => Math.random().toString(36).slice(2, 8);

async function sql(statement: string, args: Array<string | number> = []): Promise<Array<Record<string, unknown>>> {
  const db = e2eDb();
  try {
    return (await db.execute({ sql: statement, args })).rows as unknown as Array<Record<string, unknown>>;
  } finally {
    db.close();
  }
}

async function seed(request: APIRequestContext) {
  await request.post('/api/inbox/whatsapp', waLinkIp());
  await expect.poll(async () => ((await (await request.get('/api/inbox/whatsapp')).json()) as { state: { status: string } }).state.status, { timeout: 30_000 }).toBe('connected');
  const { account } = (await (await request.get('/api/inbox/whatsapp')).json()) as { account: { id: string } };
  const [acc] = await sql('SELECT id, webhook_secret FROM inbox_accounts WHERE id = ?', [account.id]);
  const tag = uid();
  const person = `1555${Math.floor(1_000_000 + Math.random() * 8_999_999)}`;
  const gid = `1203634${Math.floor(1e9 + Math.random() * 8e9)}@g.us`;
  const group = `Grupo común ${tag}`;
  const name = `Persona ${tag}`;
  const at = (m: number) => new Date(Date.now() - m * 60_000).toISOString();
  const events = [
    { type: 'message', chatId: gid, isGroup: true, chatName: group, fromMe: false, senderPhone: person, senderName: name, providerMessageId: `cg-g-${tag}`, body: `en el grupo ${tag}`, timestamp: at(3) },
    { type: 'message', chatId: `${person}@s.whatsapp.net`, isGroup: false, fromMe: false, senderPhone: person, senderName: name, providerMessageId: `cg-d-${tag}`, body: `por privado ${tag}`, timestamp: at(1) },
  ];
  const res = await request.post(`/api/inbox/webhook/${acc.id}/${acc.webhook_secret}`, { data: { events } });
  expect(res.ok(), await res.text()).toBe(true);
  const [g] = await sql('SELECT id FROM inbox_threads WHERE external_id = ? ORDER BY created_at DESC LIMIT 1', [gid]);
  const [d] = await sql('SELECT id FROM inbox_threads WHERE external_id = ? ORDER BY created_at DESC LIMIT 1', [`${person}@s.whatsapp.net`]);
  // La persona entre los integrantes guardados del grupo (y la info al día, así no se relee de WhatsApp).
  const later = new Date(Date.now() + 3600_000).toISOString();
  await sql('UPDATE inbox_threads SET info = ?, info_at = ? WHERE id = ?', [JSON.stringify({ about: '', size: 2, participants: [{ phone: person, role: 'member' }] }), later, String(g.id)]);
  await sql('UPDATE inbox_threads SET info_at = ? WHERE id = ?', [later, String(d.id)]);
  return { dm: String(d.id), group: String(g.id), groupTitle: group, name };
}

for (const size of [
  { name: 'desktop', width: 1280, height: 860 },
  { name: 'phone', width: 390, height: 844 },
]) {
  test(`Inbox: grupos en común en el panel, fuera de abrir el chat (${size.name})`, async ({ page, request }) => {
    await page.setViewportSize({ width: size.width, height: size.height });
    const s = await seed(request);
    const opened = page.waitForResponse((r) => new URL(r.url()).pathname === `/api/inbox/threads/${s.dm}` && r.request().method() === 'GET');
    await page.goto(`/en/app/inbox?t=${s.dm}`);
    const thread = page.locator('.ib-wa-thread');
    await expect(thread.getByRole('heading', { level: 2, name: s.name })).toBeVisible({ timeout: 45_000 });
    // Abrir el chat ya no trae los grupos en común.
    const body = (await (await opened).json()) as { wa?: { commonGroups?: unknown } };
    expect(body.wa?.commonGroups).toBeUndefined();

    await ensureDetailsTab(page, 'info', () => thread.locator('.wa-head-who').click());
    const card = page.getByTestId('ib-common-groups').filter({ visible: true });
    await expect(card).toBeVisible({ timeout: 30_000 });
    const row = card.getByRole('button', { name: s.groupTitle });
    await expect(row).toBeVisible();
    // Tocar el grupo lo abre.
    await row.click();
    await expect(page.locator('.ib-wa-thread').getByRole('heading', { level: 2, name: s.groupTitle })).toBeVisible({ timeout: 30_000 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  });
}
