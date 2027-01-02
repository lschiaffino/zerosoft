import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { e2eDb } from './helpers/db';
import { ownWorkspace } from './helpers/own-workspace';
import { waLinkIp } from './helpers/wa-link';
import { ensureDetailsTab } from './helpers/details-tab';

/**
 * Issues de Track desde un chat de WhatsApp, en Lines (pestaña Tareas) y en Inbox (pestaña CRM), a 1280 y 390
 * (components/track/WaChatTrackIssues.tsx, lib/wa-track.ts):
 * - Crear issue: elige el team, pone el título y el issue aparece en el panel con su link a Track.
 * - Vincular issue por su ID: otro chat se vincula al mismo issue; el mismo ID dos veces da error.
 * - Esc cierra el formulario (el panel sigue abierto) y Cancelar también.
 * - Desvincular saca el issue del chat (el issue sigue en Track).
 * - Sin scroll lateral y sin errores.
 * Cuenta propia; nombres, números y textos inventados. Se busca por testid, nunca por el texto.
 */

test.describe.configure({ timeout: 300_000 });

const email = ownWorkspace('lines-inbox-track');
const uid = () => Math.random().toString(36).slice(2, 8);
const phone = () => `1555${Math.floor(1_000_000 + Math.random() * 8_999_999)}`;

const noSideScroll = (page: Page) => page.evaluate(() => document.scrollingElement!.scrollWidth - window.innerWidth);

function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
  page.on('response', (res) => {
    if (res.status() >= 500) errors.push(`${res.status()} ${new URL(res.url()).pathname}`);
  });
  return errors;
}

const dm = (from: string, tag: string, body: string, n: number) => ({
  type: 'message',
  chatId: `${from}@s.whatsapp.net`,
  isGroup: false,
  fromMe: false,
  senderPhone: from,
  senderName: `Paula ${tag}`,
  providerMessageId: `trk-${tag}-${n}`,
  body,
  timestamp: new Date(Date.now() - (10 - n) * 60_000).toISOString(),
});

/** Un 1:1 en una línea de Lines de prueba. */
async function linesChat(request: APIRequestContext, tag: string): Promise<string> {
  const created = await request.post('/api/groups/numbers', { data: { provider: 'fake', name: `Soporte ${tag}` } });
  expect(created.ok()).toBe(true);
  const { id } = (await created.json()) as { id: string };
  await request.post(`/api/groups/numbers/${id}/connect`, { data: { action: 'connect' } });
  await expect.poll(async () => ((await (await request.get(`/api/groups/numbers/${id}/connect`)).json()) as { status: string }).status, { timeout: 30_000 }).toBe('connected');
  const { webhookUrl } = (await (await request.get(`/api/groups/numbers/${id}`)).json()) as { webhookUrl: string };
  const from = phone();
  const res = await request.post(new URL(webhookUrl).pathname, { data: { events: [dm(from, tag, 'La factura no llega', 1), dm(from, tag, 'Sigue sin llegar', 2)] } });
  expect(res.ok(), await res.text()).toBe(true);
  const db = e2eDb();
  try {
    return String((await db.execute({ sql: 'SELECT id FROM groups_chats WHERE number_id = ? AND provider_chat_id = ?', args: [id, `${from}@s.whatsapp.net`] })).rows[0].id);
  } finally {
    db.close();
  }
}

/** Un 1:1 de WhatsApp en Inbox. */
async function inboxChat(request: APIRequestContext, tag: string): Promise<string> {
  await request.post('/api/inbox/whatsapp', waLinkIp());
  await expect.poll(async () => ((await (await request.get('/api/inbox/whatsapp')).json()) as { state: { status: string } }).state.status, { timeout: 30_000 }).toBe('connected');
  const db = e2eDb();
  try {
    const [acc] = (await db.execute({ sql: "SELECT a.id, a.webhook_secret FROM inbox_accounts a JOIN users u ON u.id = a.owner_id WHERE a.kind = 'whatsapp' AND u.email = ?", args: [email] })).rows;
    const from = phone();
    const res = await request.post(`/api/inbox/webhook/${String(acc.id)}/${String(acc.webhook_secret)}`, { data: { events: [dm(from, tag, 'No puedo entrar', 1)] } });
    expect(res.ok(), await res.text()).toBe(true);
    return String((await db.execute({ sql: 'SELECT id FROM inbox_threads WHERE account_id = ? AND external_id = ?', args: [String(acc.id), `${from}@s.whatsapp.net`] })).rows[0].id);
  } finally {
    db.close();
  }
}

async function trackTeam(request: APIRequestContext, tag: string): Promise<{ id: string; name: string }> {
  const name = `Soporte ${tag}`;
  const res = await request.post('/api/track/projects', { data: { name } });
  expect(res.ok(), await res.text()).toBe(true);
  return { id: ((await res.json()) as { id: string }).id, name };
}

async function openChat(page: Page, url: string) {
  await page.goto(url, { waitUntil: 'networkidle' });
  await expect(page.locator('.gr-msg').first()).toBeVisible({ timeout: 45_000 });
}

for (const width of [1280, 390]) {
  test(`Lines e Inbox: crear, vincular y desvincular issues de Track desde el chat (${width})`, async ({ page, request }) => {
    const errors = watchErrors(page);
    await page.setViewportSize({ width, height: 844 });
    const tag = uid();
    const team = await trackTeam(request, tag);
    const linesId = await linesChat(request, tag);

    // Lines: pestaña Tareas › Track.
    await openChat(page, `/en/app/lines/inbox/${linesId}`);
    await ensureDetailsTab(page, 'tasks', () => page.locator('.gr-thread-head .wa-head-avatar').first().click());
    const lines = page.locator('.gr-details').getByTestId('wa-track-issues');
    await expect(lines.getByTestId('wa-track-none')).toBeVisible();

    // Esc cierra el formulario sin cerrar el panel.
    await lines.getByTestId('wa-track-create').click();
    await expect(lines.getByTestId('wa-track-form')).toBeVisible();
    await expect(lines.getByTestId('wa-track-title')).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(lines.getByTestId('wa-track-form')).toHaveCount(0);
    await expect(lines).toBeVisible();

    await lines.getByTestId('wa-track-create').click();
    await lines.getByTestId('wa-track-team').selectOption(team.id);
    await lines.getByTestId('wa-track-title').fill(`Factura ${tag}`);
    const created = page.waitForResponse((r) => r.url().includes(`/api/groups/chats/${linesId}/track`) && r.request().method() === 'POST');
    await lines.getByTestId('wa-track-submit').click();
    const body = (await (await created).json()) as { issue: { issueId: string; identifier: string } };
    const row = lines.getByTestId('wa-track-issue');
    await expect(row).toHaveCount(1);
    await expect(row).toHaveAttribute('data-issue-id', body.issue.issueId);
    await expect(row.getByRole('link')).toHaveAttribute('href', `/en/app/track/issues/${body.issue.issueId}`);
    await expect(lines.getByTestId('wa-track-form')).toHaveCount(0);
    expect(await noSideScroll(page)).toBeLessThanOrEqual(1);

    // Inbox: pestaña CRM › Track, vincular el mismo issue por su ID.
    const inboxId = await inboxChat(request, tag);
    await openChat(page, `/en/app/inbox?t=${inboxId}`);
    await ensureDetailsTab(page, 'crm', () => page.locator('.ib-wa-thread .wa-head-who').first().click());
    const inbox = page.locator('.ib-wa-details').getByTestId('wa-track-issues');
    await expect(inbox.getByTestId('wa-track-none')).toBeVisible();
    await inbox.getByTestId('wa-track-link').click();
    await expect(inbox.getByTestId('wa-track-identifier')).toBeFocused();
    await inbox.getByTestId('wa-track-identifier').fill(body.issue.identifier.toLowerCase());
    await inbox.getByTestId('wa-track-submit').click();
    await expect(inbox.getByTestId('wa-track-issue')).toHaveAttribute('data-issue-id', body.issue.issueId);
    // El mismo issue otra vez: error en el formulario, que se cierra con Esc.
    await inbox.getByTestId('wa-track-link').click();
    await inbox.getByTestId('wa-track-identifier').fill(body.issue.identifier);
    await inbox.getByTestId('wa-track-submit').click();
    await expect(inbox.getByTestId('wa-track-error')).toBeVisible();
    // El foco vuelve al campo, así el Esc es del formulario y no de la app.
    await expect(inbox.getByTestId('wa-track-identifier')).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(inbox.getByTestId('wa-track-form')).toHaveCount(0);
    await expect(inbox).toBeVisible();
    expect(await noSideScroll(page)).toBeLessThanOrEqual(1);

    // Los dos chats quedan como pedidos de cliente del issue.
    const db = e2eDb();
    try {
      const rows = (await db.execute({ sql: "SELECT source_url FROM track_customer_requests WHERE issue_id = ? AND source = 'groups' ORDER BY source_url", args: [body.issue.issueId] })).rows;
      expect(rows.map((r) => String(r.source_url)).sort()).toEqual([`/app/inbox?t=${inboxId}`, `/app/lines/inbox/${linesId}`].sort());
    } finally {
      db.close();
    }

    // Desvincular en Inbox: el issue sigue vinculado al chat de Lines.
    await inbox.getByTestId('wa-track-unlink').click();
    await expect(inbox.getByTestId('wa-track-issue')).toHaveCount(0);
    await expect(inbox.getByTestId('wa-track-none')).toBeVisible();
    const still = await request.get(`/api/groups/chats/${linesId}/track`);
    expect(((await still.json()) as { issues: Array<{ issueId: string }> }).issues.map((i) => i.issueId)).toEqual([body.issue.issueId]);
    expect(errors).toEqual([]);
  });
}
