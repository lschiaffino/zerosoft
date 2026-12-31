import path from 'path';
import { expect, test, type APIRequestContext, type Locator, type Page } from '@playwright/test';
import { e2eDb } from './helpers/db';
import { ownWorkspace } from './helpers/own-workspace';
import { waLinkIp } from './helpers/wa-link';
import { switchLook } from './helpers/look';

/**
 * Los avisos de sistema de WhatsApp en Inbox y Lines (lib/wa-system-notices.ts): mensajes temporales, código de
 * seguridad, llamada perdida, cifrado, link de invitación, aprobación de admins, mensaje fijado. Llegan por el
 * WhatsApp falso con `fake_evolution`, que pasa por el mismo parser que Evolution con el parche 0025.
 *
 * Centrados, con su ícono, sin menú; no suman no leídos; "Cambiar duración" en el aviso de mensajes temporales de un
 * grupo abre el ajuste. En Actual y Retro (y los otros tres aspectos en las capturas), claro y oscuro, a 1280 y 390.
 *
 * Teléfonos, ids y nombres inventados.
 */

test.describe.configure({ timeout: 420_000 });

ownWorkspace('wa-system-notices');

const FIRST_MS = 60_000;
const SHOTS = process.env.E2E_SHOTS_DIR ?? (process.env.CI ? 'e2e-results/shots' : '');
const uid = () => Math.random().toString(36).slice(2, 8);
const phone = () => `1555${Math.floor(1_000_000 + Math.random() * 8_999_999)}`;
const minutesAgo = (n: number) => Math.floor((Date.now() - n * 60_000) / 1000);

async function sql(statement: string, args: Array<string | number> = []): Promise<Array<Record<string, unknown>>> {
  const db = e2eDb();
  try {
    return (await db.execute({ sql: statement, args })).rows as unknown as Array<Record<string, unknown>>;
  } finally {
    db.close();
  }
}

function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
  page.on('response', (res) => {
    if (res.status() >= 500) errors.push(`${res.status()} ${res.url()}`);
  });
  return errors;
}

async function noSideScroll(page: Page) {
  const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(over).toBeLessThanOrEqual(0);
}

async function shot(page: Page, name: string) {
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `wa-notices-${name}.png`), animations: 'disabled' });
}

/** Un webhook de Evolution envuelto para el WhatsApp falso. */
const evo = (event: string, data: unknown) => ({ type: 'fake_evolution', body: { event, data } });

/** Lo que llega para un grupo y un 1:1: mensajes y avisos, en el orden en que pasaron. */
function scenario(tag: string) {
  const gid = `1203634${Math.floor(1e9 + Math.random() * 8e9)}@g.us`;
  const dm = phone();
  const ana = phone();
  const beto = phone();
  const groupTitle = `Avisos grupo ${tag}`;
  const dmName = `Contacto ${tag}`;
  const msg = (chatId: string, id: string, body: string, from: string, name: string, mins: number, isGroup: boolean) => ({
    type: 'message',
    chatId,
    isGroup,
    ...(isGroup ? { chatName: groupTitle } : {}),
    fromMe: false,
    senderPhone: from,
    senderName: name,
    providerMessageId: id,
    body,
    timestamp: new Date(minutesAgo(mins) * 1000).toISOString(),
  });
  const stub = (chatId: string, id: string, type: string | number, params: string[], mins: number, participant?: string) => ({
    key: { remoteJid: chatId, fromMe: false, id, ...(participant ? { participant: `${participant}@s.whatsapp.net` } : {}) },
    messageTimestamp: minutesAgo(mins),
    messageStubType: type,
    messageStubParameters: params,
    zsSystem: true,
  });
  const dmJid = `${dm}@s.whatsapp.net`;
  const events = [
    msg(gid, `g1-${tag}`, `Hola grupo ${tag}`, ana, `Ana ${tag}`, 30, true),
    msg(gid, `g2-${tag}`, `Buen día ${tag}`, beto, `Beto ${tag}`, 29, true),
    msg(dmJid, `d1-${tag}`, `Hola ${tag}`, dm, dmName, 30, false),
    // Historial: el aviso de cifrado al principio del 1:1.
    evo('messages.set', { messages: [stub(dmJid, `enc-${tag}`, 39, [], 31)] }),
    // En vivo, en el grupo.
    { type: 'group', chatId: gid, event: 'ephemeral', seconds: 604_800, author: ana },
    evo('messages.upsert', stub(gid, `inv-${tag}`, 'GROUP_CHANGE_INVITE_LINK', [], 20, ana)),
    evo('messages.upsert', stub(gid, `apr-${tag}`, 145, ['on'], 19, beto)),
    evo('messages.upsert', stub(gid, `sec-${tag}`, 'E2E_IDENTITY_CHANGED', [`${beto}@s.whatsapp.net`], 18)),
    evo('messages.upsert', stub(gid, `pin-${tag}`, 'PINNED_MESSAGE_IN_CHAT', [], 17, ana)),
    // En vivo, en el 1:1: mensajes temporales (protocolMessage), código de seguridad y una llamada perdida.
    evo('messages.upsert', { key: { remoteJid: dmJid, fromMe: false, id: `eph-${tag}` }, message: { protocolMessage: { type: 'EPHEMERAL_SETTING', ephemeralExpiration: 86_400 } }, messageTimestamp: minutesAgo(20) }),
    evo('messages.upsert', stub(dmJid, `dsec-${tag}`, 38, [dmJid], 19)),
    { type: 'call', chatId: dmJid, callId: `call-${tag}`, direction: 'in', status: 'missed', senderPhone: dm, isVideo: false, timestamp: new Date(minutesAgo(18) * 1000).toISOString() },
    evo('messages.upsert', stub(dmJid, `miss-${tag}`, 'CALL_MISSED_VIDEO', [], 17)),
  ];
  return { gid, dmJid, groupTitle, dmName, events };
}

async function inboxSetup(request: APIRequestContext) {
  await request.post('/api/inbox/whatsapp', waLinkIp());
  await expect.poll(async () => ((await (await request.get('/api/inbox/whatsapp')).json()) as { state: { status: string } }).state.status, { timeout: 30_000 }).toBe('connected');
  const { account } = (await (await request.get('/api/inbox/whatsapp')).json()) as { account: { id: string } };
  const [acc] = await sql('SELECT id, webhook_secret FROM inbox_accounts WHERE id = ?', [account.id]);
  const s = scenario(uid());
  for (const ev of s.events) {
    const res = await request.post(`/api/inbox/webhook/${acc.id}/${acc.webhook_secret}`, { data: { events: [ev] } });
    expect(res.ok(), await res.text()).toBe(true);
  }
  const [group] = await sql('SELECT id FROM inbox_threads WHERE account_id = ? AND external_id = ?', [account.id, s.gid]);
  const [dm] = await sql('SELECT id, unread FROM inbox_threads WHERE account_id = ? AND external_id = ?', [account.id, s.dmJid]);
  return { ...s, groupId: String(group.id), dmId: String(dm.id), dmUnread: Number(dm.unread) };
}

async function linesSetup(request: APIRequestContext) {
  const created = await request.post('/api/groups/numbers', { data: { provider: 'fake', name: `Avisos ${uid()}` } });
  expect(created.ok(), await created.text()).toBe(true);
  const { id: numberId } = (await created.json()) as { id: string };
  await request.post(`/api/groups/numbers/${numberId}/connect`, { data: { action: 'connect' } });
  await expect.poll(async () => ((await (await request.get(`/api/groups/numbers/${numberId}/connect`)).json()) as { status: string }).status, { timeout: 30_000 }).toBe('connected');
  const { webhookUrl } = (await (await request.get(`/api/groups/numbers/${numberId}`)).json()) as { webhookUrl: string };
  const s = scenario(uid());
  for (const ev of s.events) {
    const res = await request.post(new URL(webhookUrl).pathname, { data: { events: [ev] } });
    expect(res.ok(), await res.text()).toBe(true);
  }
  const [group] = await sql('SELECT id FROM groups_chats WHERE number_id = ? AND provider_chat_id = ?', [numberId, s.gid]);
  const [dm] = await sql('SELECT id, unread_count FROM groups_chats WHERE number_id = ? AND provider_chat_id = ?', [numberId, s.dmJid]);
  return { ...s, numberId, groupId: String(group.id), dmId: String(dm.id), dmUnread: Number(dm.unread_count) };
}

/** Los avisos esperados de cada chat, por data-kind, en orden (el de mensajes temporales del grupo llega en vivo sin hora: es el último). */
const GROUP_KINDS = ['inviteLink', 'approval', 'security', 'pin', 'ephemeral'];
const DM_KINDS = ['encrypted', 'ephemeral', 'security', 'missedCall', 'missedCall'];

async function checkNotices(thread: Locator, kinds: string[]) {
  const notices = thread.getByTestId('wa-group-event');
  await expect(notices).toHaveCount(kinds.length, { timeout: FIRST_MS });
  expect(await notices.evaluateAll((els) => els.map((el) => el.getAttribute('data-kind')))).toEqual(kinds);
  for (const n of await notices.all()) {
    // Centrado y con su ícono, y dentro del chat (no corta el texto).
    await expect(n.locator('.wa-sys-icon svg')).toHaveCount(1);
    const box = (await n.boundingBox())!;
    const parent = (await n.locator('xpath=..').boundingBox())!;
    expect(Math.abs(box.x + box.width / 2 - (parent.x + parent.width / 2))).toBeLessThan(3);
    expect(box.x).toBeGreaterThanOrEqual(parent.x - 1);
    expect(box.x + box.width).toBeLessThanOrEqual(parent.x + parent.width + 1);
  }
  // Sin menú de mensaje: clic derecho en un aviso no abre nada.
  await notices.first().click({ button: 'right' });
  await expect(thread.page().locator('[role="menu"]')).toHaveCount(0);
}

test('Inbox: los avisos en el grupo y en el 1:1, sin no leídos, y "Cambiar duración" abre el ajuste', async ({ page, request }) => {
  await page.setViewportSize({ width: 1280, height: 860 });
  const errors = watchErrors(page);
  const s = await inboxSetup(request);
  // Los avisos no suman no leídos: solo el mensaje.
  expect(s.dmUnread).toBe(1);
  // La llamada perdida en vivo y el stub de la otra: dos avisos; el de cifrado no es la vista previa.
  const [dmRow] = await sql('SELECT preview FROM inbox_threads WHERE id = ?', [s.dmId]);
  expect(String(dmRow.preview)).toContain('missedCall');

  await page.goto(`/en/app/inbox?t=${s.dmId}`, { waitUntil: 'networkidle' });
  const thread = page.locator('.ib-wa-thread');
  await checkNotices(thread, DM_KINDS);
  await expect(thread.getByTestId('wa-sys-action')).toHaveCount(0);

  await page.goto(`/en/app/inbox?t=${s.groupId}`, { waitUntil: 'networkidle' });
  await checkNotices(thread, GROUP_KINDS);
  const action = thread.getByTestId('wa-sys-action');
  await expect(action).toBeVisible({ timeout: FIRST_MS });
  await action.click();
  await expect(page.getByTestId('group-ephemeral')).toBeFocused({ timeout: 15_000 });
  expect(errors, errors.join('\n')).toEqual([]);
});

test('Lines: los avisos en el grupo y en el 1:1, sin no leídos, y "Cambiar duración" abre el ajuste', async ({ page, request }) => {
  await page.setViewportSize({ width: 1280, height: 860 });
  const errors = watchErrors(page);
  const s = await linesSetup(request);
  try {
    // El mensaje y la llamada perdida (Lines la guarda como llamada y la cuenta, como WhatsApp); los avisos no suman.
    expect(s.dmUnread).toBe(2);
    await page.goto(`/en/app/lines/inbox/${s.dmId}`, { waitUntil: 'networkidle' });
    const thread = page.locator('.wa-thread');
    // Lines guarda la llamada perdida en vivo como llamada (su propia línea), no como aviso: queda el stub.
    await checkNotices(thread, ['encrypted', 'ephemeral', 'security', 'missedCall']);
    await expect(thread.getByTestId('wa-sys-action')).toHaveCount(0);

    await page.goto(`/en/app/lines/inbox/${s.groupId}`, { waitUntil: 'networkidle' });
    await checkNotices(thread, GROUP_KINDS);
    const action = thread.getByTestId('wa-sys-action');
    await expect(action).toBeVisible({ timeout: FIRST_MS });
    await action.click();
    await expect(page.getByTestId('lines-group-ephemeral')).toBeFocused({ timeout: 15_000 });
    expect(errors, errors.join('\n')).toEqual([]);
  } finally {
    await request.delete(`/api/groups/numbers/${s.numberId}`).catch(() => null);
  }
});

test('los avisos en los aspectos, claro y oscuro, a 1280 y 390', async ({ page, request, baseURL }) => {
  const inbox = await inboxSetup(request);
  const lines = await linesSetup(request);
  try {
    for (const look of ['current', 'retro', 'lines', 'classic', 'liquid'] as const) {
      await switchLook(page, look);
      // Actual y Retro: las cuatro combinaciones en cada app. Los otros tres: una de cada una.
      const combos: Array<readonly ['inbox' | 'lines', 'light' | 'dark', number]> =
        look === 'current' || look === 'retro'
          ? [
              ['inbox', 'light', 1280],
              ['inbox', 'dark', 390],
              ['lines', 'dark', 1280],
              ['lines', 'light', 390],
              ['inbox', 'dark', 1280],
              ['lines', 'light', 1280],
            ]
          : [
              ['inbox', 'dark', 390],
              ['lines', 'light', 1280],
            ];
      for (const [app, theme, width] of combos) {
        await test.step(`${app} ${look} ${theme} ${width}`, async () => {
          // Fuera de la app antes de cambiar tema y ancho: la página del paso anterior, abierta, se recargaba sola y
          // cortaba el goto siguiente con net::ERR_ABORTED (de Inbox a 390 a Lines a 1280, CI del PR #2068), como en
          // switchLook y wa-row-draft-looks.
          await page.goto('about:blank');
          await page.context().addCookies([{ name: 'zs_theme', value: theme, url: baseURL! }]);
          await page.setViewportSize({ width, height: width < 500 ? 844 : 860 });
          const s = app === 'inbox' ? inbox : lines;
          for (const [chat, kinds] of [
            [s.groupId, GROUP_KINDS],
            [s.dmId, app === 'inbox' ? DM_KINDS : DM_KINDS.slice(0, 4)],
          ] as const) {
            await page.goto(app === 'inbox' ? `/en/app/inbox?t=${chat}` : `/en/app/lines/inbox/${chat}`, { waitUntil: 'networkidle' });
            await expect(page.locator('html')).toHaveAttribute('data-look', look);
            const thread = page.locator(app === 'inbox' ? '.ib-wa-thread' : '.wa-thread');
            const notices = thread.getByTestId('wa-group-event');
            await expect(notices).toHaveCount(kinds.length, { timeout: FIRST_MS });
            await notices.first().scrollIntoViewIfNeeded();
            // Se lee: el texto no tiene el mismo color que el fondo.
            const [fg, bg] = await notices.first().evaluate((el) => [getComputedStyle(el).color, getComputedStyle(el).backgroundColor]);
            expect(fg).not.toBe(bg);
            await noSideScroll(page);
            await shot(page, `${app}-${chat === s.groupId ? 'group' : 'dm'}-${look}-${theme}-${width}`);
          }
        });
      }
    }
  } finally {
    await page.request.put('/api/profile/look', { data: { look: 'current' } }).catch(() => null);
    await request.delete(`/api/groups/numbers/${lines.numberId}`).catch(() => null);
  }
});
