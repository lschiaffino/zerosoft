/**
 * Historial de archivado (lib/archive-events.ts): qué se anota al archivar en Inbox y Lines (también desde el
 * teléfono), el estado del pedido a WhatsApp, y que nadie ve el historial de otro. Con el WhatsApp falso; nombres y
 * números inventados.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getDb } from '@/lib/db';
import { applyThreadAction, type AccountRow } from '@/lib/inbox/core';
import { connectWhatsapp, ingestWhatsappEvents } from '@/lib/inbox/whatsapp';
import { resetFakeProvider } from '@/lib/groups-provider-fake';
import { connectNumber, createNumber, getNumberRowById, ingestEvents, updateChat, type NumberRow } from '@/lib/groups';
import { chatAccessSql, viewerFrom } from '@/lib/groups-access';
import { deliveryOf, listArchiveHistory, recordArchiveEvents } from '@/lib/archive-events';
import { eraseNow } from '@/lib/privacy';
import { makeUser } from './helpers';

beforeEach(() => {
  vi.stubEnv('GROUPS_FAKE', '1');
  vi.stubEnv('INBOX_FAKE', '1');
  vi.stubEnv('RATE_LIMIT_DISABLED', 'true');
  resetFakeProvider();
});
afterEach(() => vi.unstubAllEnvs());

const fakeState = (id: string) => (globalThis as unknown as { __groupsFake: Map<string, { connectedAt: number | null }> }).__groupsFake.get(id);

function inbound(chatId: string) {
  return {
    type: 'message' as const,
    chatId,
    isGroup: false,
    fromMe: false,
    senderPhone: chatId.replace(/@.*/, ''),
    senderName: 'Persona Prueba',
    providerMessageId: `m-${Math.random().toString(36).slice(2)}`,
    body: 'hola',
    timestamp: new Date().toISOString(),
  };
}

async function inboxSetup(label: string): Promise<{ owner: string; account: AccountRow }> {
  const u = await makeUser(label);
  const { account } = await connectWhatsapp(u.id);
  await getDb().prepare("UPDATE inbox_accounts SET status = 'connected' WHERE id = ?").run(account.id);
  const s = fakeState(`inbox-${account.id}`);
  if (s) s.connectedAt = Date.now() - 5000;
  return { owner: u.id, account: { ...account, status: 'connected' } };
}

async function inboxThread(account: AccountRow, jid: string): Promise<string> {
  await ingestWhatsappEvents(account, [inbound(jid)]);
  const r = (await getDb().prepare('SELECT id FROM inbox_threads WHERE account_id = ? AND external_id = ?').get(account.id, jid)) as { id: string };
  return r.id;
}

async function linesSetup(label: string): Promise<{ ws: string; number: NumberRow }> {
  const u = await makeUser(label);
  const n = await createNumber(u.id, u.id, { provider: 'fake' });
  await connectNumber(u.id, n.id);
  const s = fakeState(n.id);
  if (s) s.connectedAt = Date.now() - 5000;
  await getDb().prepare("UPDATE groups_numbers SET status = 'connected' WHERE id = ?").run(n.id);
  return { ws: u.id, number: (await getNumberRowById(n.id))! };
}

async function linesChat(number: NumberRow, jid: string): Promise<string> {
  await ingestEvents(number, [inbound(jid)]);
  const r = (await getDb().prepare('SELECT id FROM groups_chats WHERE number_id = ? AND provider_chat_id = ?').get(number.id, jid)) as { id: string };
  return r.id;
}

describe('historial de archivado en Inbox', () => {
  it('anota archivar y desarchivar desde la app, una vez por cambio real', async () => {
    const { owner, account } = await inboxSetup('arch-hist-inbox');
    const a = await inboxThread(account, '5491100009001@s.whatsapp.net');
    const b = await inboxThread(account, '5491100009002@s.whatsapp.net');
    await applyThreadAction(owner, [a, b], { action: 'archive' }, undefined, 'bulk');
    // Archivar lo que ya está archivado no suma nada.
    await applyThreadAction(owner, [a], { action: 'archive' });
    await applyThreadAction(owner, [a], { action: 'unarchive' });
    const page = await listArchiveHistory('inbox', owner);
    expect(page.items.map((i) => [i.chatId, i.archived, i.source])).toEqual(
      expect.arrayContaining([
        [a, false, 'app'],
        [a, true, 'bulk'],
        [b, true, 'bulk'],
      ]),
    );
    expect(page.items).toHaveLength(3);
    expect(page.items[0]).toMatchObject({ chatId: a, archived: false });
    // El pedido a WhatsApp solo se muestra en el último cambio de cada chat.
    const older = page.items.find((i) => i.chatId === a && i.archived);
    expect(older?.delivery).toBeNull();
    expect(page.items[0].delivery).not.toBeNull();
  });

  it('anota lo que llega del teléfono como "phone" y filtra por origen', async () => {
    const { owner, account } = await inboxSetup('arch-hist-phone');
    const jid = '5491100009011@s.whatsapp.net';
    const t = await inboxThread(account, jid);
    await ingestWhatsappEvents(account, [{ type: 'archive', chatId: jid, archived: true }]);
    const phone = await listArchiveHistory('inbox', owner, { source: 'phone' });
    expect(phone.items.map((i) => [i.chatId, i.archived])).toEqual([[t, true]]);
    expect(phone.items[0].delivery).toBeNull();
    expect((await listArchiveHistory('inbox', owner, { source: 'app' })).items).toEqual([]);
  });

  it('pagina lo más nuevo primero', async () => {
    const { owner, account } = await inboxSetup('arch-hist-page');
    const t = await inboxThread(account, '5491100009021@s.whatsapp.net');
    for (let i = 0; i < 5; i++) await recordArchiveEvents('inbox', owner, [t], i % 2 === 0, 'app', null, new Date(Date.UTC(2026, 11, 1, 10, i)));
    const first = await listArchiveHistory('inbox', owner, { limit: 2 });
    expect(first.items.map((i) => i.at)).toEqual(['2026-12-01T10:04:00.000Z', '2026-12-01T10:03:00.000Z']);
    expect(first.next).toBeTruthy();
    const second = await listArchiveHistory('inbox', owner, { limit: 2, cursor: first.next });
    expect(second.items.map((i) => i.at)).toEqual(['2026-12-01T10:02:00.000Z', '2026-12-01T10:01:00.000Z']);
    const third = await listArchiveHistory('inbox', owner, { limit: 2, cursor: second.next });
    expect(third.items).toHaveLength(1);
    expect(third.next).toBeNull();
  });

  it('otra persona nunca ve el historial ajeno, aunque se anote con su id', async () => {
    const { owner, account } = await inboxSetup('arch-hist-own');
    const other = await makeUser('arch-hist-other');
    const t = await inboxThread(account, '5491100009031@s.whatsapp.net');
    await applyThreadAction(owner, [t], { action: 'archive' });
    expect((await listArchiveHistory('inbox', other.id)).items).toEqual([]);
    // Una fila mal anotada con el alcance de otra persona tampoco aparece: el chat tiene que ser suyo.
    await recordArchiveEvents('inbox', other.id, [t], true, 'app');
    expect((await listArchiveHistory('inbox', other.id)).items).toEqual([]);
    // Y las acciones sobre chats ajenos no anotan nada.
    await applyThreadAction(other.id, [t], { action: 'unarchive' });
    expect((await listArchiveHistory('inbox', owner)).items).toHaveLength(1);
  });
});

describe('historial de archivado en Lines', () => {
  it('anota archivar desde la app, con quién lo hizo, y lo del teléfono', async () => {
    const { ws, number } = await linesSetup('arch-hist-lines');
    const jid = '5491100009041@s.whatsapp.net';
    const c = await linesChat(number, jid);
    await updateChat(ws, c, { archived: true }, ws);
    await ingestEvents(number, [{ type: 'archive', chatId: jid, archived: false }]);
    const page = await listArchiveHistory('lines', ws);
    expect(page.items.map((i) => [i.archived, i.source])).toEqual(
      expect.arrayContaining([
        [true, 'app'],
        [false, 'phone'],
      ]),
    );
    expect(page.items.find((i) => i.source === 'app')?.actorId).toBe(ws);
  });

  it('con acceso por etiqueta, una persona solo ve los chats que tiene asignados', async () => {
    const { ws, number } = await linesSetup('arch-hist-lines-acl');
    const mine = await linesChat(number, '5491100009051@s.whatsapp.net');
    const notMine = await linesChat(number, '5491100009052@s.whatsapp.net');
    const member = await makeUser('arch-hist-member');
    await getDb().prepare('UPDATE groups_chats SET assigned_to = ? WHERE id = ?').run(member.id, mine);
    await updateChat(ws, mine, { archived: true }, ws);
    await updateChat(ws, notMine, { archived: true }, ws);
    const viewer = viewerFrom(ws, member.id, 'member', { labelAccess: true, maskRoles: [] } as unknown as Parameters<typeof viewerFrom>[3]);
    const seen = await listArchiveHistory('lines', ws, { access: chatAccessSql(viewer) });
    expect(seen.items.map((i) => i.chatId)).toEqual([mine]);
    // Otro workspace no ve nada.
    const stranger = await makeUser('arch-hist-stranger');
    expect((await listArchiveHistory('lines', stranger.id)).items).toEqual([]);
  });
});

describe('estado del pedido a WhatsApp', () => {
  it('distingue mandado, pendiente, fallado y salteado', () => {
    expect(deliveryOf({ done_at: '2026-12-31T10:00:00Z', last_error: '', attempts: 1 })?.status).toBe('sent');
    expect(deliveryOf({ done_at: null, last_error: '', attempts: 0 })?.status).toBe('pending');
    expect(deliveryOf({ done_at: null, last_error: 'provider_error', attempts: 3 })).toEqual({ status: 'failed', error: 'provider_error' });
    expect(deliveryOf({ done_at: '2026-12-31T10:00:00Z', last_error: 'gone', attempts: 0 })?.status).toBe('skipped');
    expect(deliveryOf(null)).toBeNull();
  });
});

describe('privacidad', () => {
  it('se borra con la cuenta', async () => {
    const { owner, account } = await inboxSetup('arch-hist-erase');
    const t = await inboxThread(account, '5491100009061@s.whatsapp.net');
    await applyThreadAction(owner, [t], { action: 'archive' });
    const count = async () => Number(((await getDb().prepare('SELECT COUNT(*) AS n FROM archive_events WHERE user_id = ?').get(owner)) as { n: number }).n);
    expect(await count()).toBe(1);
    await eraseNow(owner, 'account');
    expect(await count()).toBe(0);
  });
});

describe('asistente: historial de archivado', () => {
  it('inbox_archive_history da lo de quien pregunta y nada de otro', async () => {
    const { ALL_TOOLS } = await import('@/lib/assistant/tools');
    const tool = ALL_TOOLS.find((x) => x.name === 'inbox_archive_history') as unknown as { run: (ctx: unknown, i: unknown) => Promise<{ items: Array<{ chatId: string }> }> };
    expect(tool).toBeTruthy();
    expect(ALL_TOOLS.some((x) => x.name === 'lines_archive_history')).toBe(true);
    const { owner, account } = await inboxSetup('arch-hist-asst');
    const other = await makeUser('arch-hist-asst-other');
    const t = await inboxThread(account, '5491100009071@s.whatsapp.net');
    await applyThreadAction(owner, [t], { action: 'archive' });
    const user = (id: string) => ({ id, role: 'owner', apps: '*' });
    const mine = await tool.run({ personId: owner, workspaceId: owner, user: user(owner) }, {});
    expect(mine.items.map((i) => i.chatId)).toEqual([t]);
    const theirs = await tool.run({ personId: other.id, workspaceId: other.id, user: user(other.id) }, {});
    expect(theirs.items).toEqual([]);
  });
});
