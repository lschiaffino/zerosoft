/**
 * Ajustes del grupo de WhatsApp (quién escribe, quién edita la info, mensajes
 * temporales y la foto) en Inbox y en Lines: lo que llega de Evolution, el
 * aviso en el chat, lo que guarda cada app y quién puede cambiarlos. Con el
 * WhatsApp falso y números inventados.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getDb } from '@/lib/db';
import { resetFakeProvider } from '@/lib/groups-provider-fake';
import { ephemeralOf, parseEvolutionWebhook } from '@/lib/groups-provider-bridge';
import { connectNumber, createGroups, createNumber, getChat, getNumberRowById, ingestEvents, type NumberRow } from '@/lib/groups';
import { updateGroupSettings } from '@/lib/groups-org';
import { connectWhatsapp, ingestWhatsappEvents } from '@/lib/inbox/whatsapp';
import { getAccountById } from '@/lib/inbox/core';
import { createWhatsappGroup } from '@/lib/inbox/new-chat';
import { cleanGroupSettingsPatch } from '@/lib/inbox/wa-group-members';
import { parseThreadInfo } from '@/lib/inbox/wa-meta';
import { InboxError } from '@/lib/inbox/types';
import { adminsOnlyFor, ephemeralSpan, groupEventMessage, groupEventId, personLabel } from '@/lib/wa-group-events';
import { settingsOfEvent } from '@/lib/wa-group-system';
import { makeUser } from './helpers';

const session = vi.hoisted(() => ({ user: null as null | Record<string, unknown> }));
vi.mock('@/lib/session', async (orig) => ({ ...((await orig()) as object), getCurrentUser: async () => session.user }));

const inboxRoute = await import('@/lib/routes/inbox/threads/[id]/wa/route');

beforeEach(() => {
  vi.stubEnv('GROUPS_FAKE', '1');
  vi.stubEnv('INBOX_FAKE', '1');
  vi.stubEnv('GROUPS_PUSH_FAKE', '1');
  vi.stubEnv('RATE_LIMIT_DISABLED', 'true');
  resetFakeProvider();
  vi.spyOn(console, 'info').mockImplementation(() => undefined);
});
afterEach(() => {
  session.user = null;
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

const ME = '15550000001';
type FakeGroup = { participants: Array<{ phone: string; role: string }>; announce?: boolean; locked?: boolean; ephemeral?: number; picture?: string };
type FakeState = { connectedAt: number | null; groups: Map<string, FakeGroup> };
const fake = (id: string) => (globalThis as unknown as { __groupsFake: Map<string, FakeState> }).__groupsFake.get(id);
const post = (body: unknown) => new Request('http://x/api', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
const ctx = (id: string) => ({ params: Promise.resolve({ id }) });

async function inboxGroup(label: string) {
  const u = await makeUser(label);
  const { account: acc } = await connectWhatsapp(u.id);
  await getDb().prepare("UPDATE inbox_accounts SET status = 'connected', address = ? WHERE id = ?").run(ME, acc.id);
  const s = fake(`inbox-${acc.id}`);
  if (s) s.connectedAt = Date.now() - 5000;
  const thread = await createWhatsappGroup(u.id, { name: `Grupo ${label}`, phones: ['15550101000'] });
  session.user = { ...u, role: 'owner', apps: '*' };
  return { u, accountId: acc.id, thread, g: () => fake(`inbox-${acc.id}`)!.groups.get(thread.external_id)! };
}

async function inboxPost(threadId: string, body: unknown) {
  const res = await inboxRoute.POST(post(body), ctx(threadId));
  return { status: res.status, data: (await res.json()) as { settings?: { announce: boolean; locked: boolean; ephemeral: number; role: string | null }; error?: string } };
}

async function inboxNotices(threadId: string) {
  const rows = (await getDb().prepare("SELECT meta FROM inbox_messages WHERE thread_id = ? AND media_type = 'system' ORDER BY sent_at").all(threadId)) as Array<{ meta: string }>;
  return rows.map((r) => (JSON.parse(r.meta) as { sys: { t: string; v?: number; by?: { p: string } } }).sys).filter((e) => e.t !== 'create');
}

/** La línea pasa a ser un miembro común del grupo (en el WhatsApp falso y en lo guardado). */
async function inboxDemoteMe(threadId: string, g: FakeGroup) {
  g.participants = g.participants.map((p) => (p.phone === ME ? { ...p, role: 'member' } : p));
  const row = (await getDb().prepare('SELECT info FROM inbox_threads WHERE id = ?').get(threadId)) as { info: string | null };
  const info = (row.info ? JSON.parse(row.info) : {}) as { participants?: Array<{ phone: string; role: string }> };
  info.participants = g.participants.map((p) => ({ ...p }));
  await getDb().prepare('UPDATE inbox_threads SET info = ?, info_at = ? WHERE id = ?').run(JSON.stringify(info), new Date().toISOString(), threadId);
}

async function line(label: string): Promise<{ ws: string; n: NumberRow }> {
  const u = await makeUser(label);
  const n = await createNumber(u.id, u.id, { provider: 'fake', name: 'Ventas' });
  await connectNumber(u.id, n.id);
  const s = fake(n.id);
  if (s) s.connectedAt = Date.now() - 5000;
  await getDb().prepare("UPDATE groups_numbers SET status = 'connected', phone = ? WHERE id = ?").run(ME, n.id);
  return { ws: u.id, n: (await getNumberRowById(n.id))! };
}

describe('ajustes del grupo (puro)', () => {
  it('Evolution: groups.update con autor trae solo admins escriben, editan y los mensajes temporales', () => {
    expect(parseEvolutionWebhook({ event: 'groups.update', data: [{ id: '1@g.us', announce: false, restrict: true, author: '5491100000002@s.whatsapp.net' }] })).toEqual([
      { type: 'group', chatId: '1@g.us', event: 'announce', on: false, author: '5491100000002' },
      { type: 'group', chatId: '1@g.us', event: 'locked', on: true, author: '5491100000002' },
    ]);
    expect(parseEvolutionWebhook({ event: 'groups.update', data: [{ id: '1@g.us', ephemeralDuration: 604800, author: '5491100000002@s.whatsapp.net' }] })).toEqual([
      { type: 'group', chatId: '1@g.us', event: 'ephemeral', seconds: 604800, author: '5491100000002' },
    ]);
    // Sin autor (la metadata al conectar) no es un aviso.
    expect(parseEvolutionWebhook({ event: 'groups.update', data: [{ id: '1@g.us', announce: true }] })).toEqual([]);
  });

  it('los mensajes temporales: valores raros no cuentan; el texto dice cuánto', () => {
    expect(ephemeralOf(86400)).toBe(86400);
    expect(ephemeralOf('0')).toBe(0);
    expect(ephemeralOf(undefined)).toBeNull();
    expect(ephemeralOf(-5)).toBeNull();
    expect(ephemeralOf('x')).toBeNull();
    expect(ephemeralSpan(86_400)).toBe('day');
    expect(ephemeralSpan(604_800)).toBe('week');
    expect(ephemeralSpan(7_776_000)).toBe('quarter');
    expect(ephemeralSpan(3600)).toBe('other');
  });

  it('el texto del aviso: mío, de otro, sin saber quién; prendido y apagado', () => {
    const name = (p: { p: string; n?: string }) => personLabel(p, 'Alguien');
    expect(groupEventMessage({ t: 'announce', by: { p: 'me' }, v: 1 }, name).key).toBe('announceOnMe');
    expect(groupEventMessage({ t: 'announce', by: { p: '5491100000002', n: 'Ana' }, v: 0 }, name)).toEqual({ key: 'announceOff', values: { by: 'Ana' } });
    expect(groupEventMessage({ t: 'locked', v: 1 }, name).key).toBe('lockedOnUnknown');
    expect(groupEventMessage({ t: 'ephemeral', by: { p: 'me' }, v: 604_800 }, name)).toEqual({ key: 'ephemeralOnMe', values: { by: '', span: 'week' } });
    expect(groupEventMessage({ t: 'ephemeral', by: { p: 'me' }, v: 0 }, name).key).toBe('ephemeralOffMe');
    // Prender y apagar en el mismo minuto son dos avisos.
    const at = '2026-11-28T12:00:00.000Z';
    expect(groupEventId({ t: 'announce', by: { p: 'me' }, v: 1 }, at, '1@g.us')).not.toBe(groupEventId({ t: 'announce', by: { p: 'me' }, v: 0 }, at, '1@g.us'));
  });

  it('lo que cada aviso cambia, y cuándo se saca el campo de mensaje', () => {
    expect(settingsOfEvent({ t: 'announce', v: 1 })).toEqual({ announce: true });
    expect(settingsOfEvent({ t: 'locked', v: 0 })).toEqual({ locked: false });
    expect(settingsOfEvent({ t: 'ephemeral', v: 86_400 })).toEqual({ ephemeral: 86_400 });
    expect(settingsOfEvent({ t: 'subject', subject: 'x' })).toEqual({});
    expect(adminsOnlyFor(true, 'member')).toBe(true);
    expect(adminsOnlyFor(true, 'admin')).toBe(false);
    expect(adminsOnlyFor(true, null)).toBe(false);
    expect(adminsOnlyFor(false, 'member')).toBe(false);
  });

  it('cleanGroupSettingsPatch valida cada campo', () => {
    expect(cleanGroupSettingsPatch({ announce: true, ephemeral: 86_400 })).toEqual({ announce: true, ephemeral: 86_400 });
    expect(cleanGroupSettingsPatch({ picture: null })).toEqual({ picture: null });
    expect(() => cleanGroupSettingsPatch({})).toThrow(InboxError);
    expect(() => cleanGroupSettingsPatch({ announce: 'yes' })).toThrow(InboxError);
    expect(() => cleanGroupSettingsPatch({ ephemeral: 3600 })).toThrow(InboxError);
    expect(() => cleanGroupSettingsPatch({ picture: { url: '/x.gif', mimetype: 'image/gif' } })).toThrow(InboxError);
  });
});

describe('Inbox: ajustes del grupo', () => {
  it('un admin los cambia en WhatsApp, quedan guardados, con su aviso; lo mismo otra vez no hace nada', async () => {
    const { thread, g } = await inboxGroup('wgs-inbox-admin');
    const a = await inboxPost(thread.id, { action: 'groupSettings', announce: true });
    expect(a.status).toBe(200);
    expect(a.data.settings).toMatchObject({ announce: true, locked: false, ephemeral: 0 });
    const b = await inboxPost(thread.id, { action: 'groupSettings', locked: true, ephemeral: 604_800 });
    expect(b.data.settings).toMatchObject({ announce: true, locked: true, ephemeral: 604_800 });
    expect(g()).toMatchObject({ announce: true, locked: true, ephemeral: 604_800 });
    const info = parseThreadInfo(((await getDb().prepare('SELECT info FROM inbox_threads WHERE id = ?').get(thread.id)) as { info: string }).info);
    expect(info).toMatchObject({ announce: true, locked: true, ephemeral: 604_800 });
    expect(await inboxNotices(thread.id)).toEqual([
      { t: 'announce', by: { p: 'me' }, v: 1 },
      { t: 'locked', by: { p: 'me' }, v: 1 },
      { t: 'ephemeral', by: { p: 'me' }, v: 604_800 },
    ]);
    // Lo mismo otra vez: no va a WhatsApp ni deja aviso.
    g().announce = false;
    expect((await inboxPost(thread.id, { action: 'groupSettings', announce: true })).status).toBe(200);
    expect(g().announce).toBe(false);
    expect(await inboxNotices(thread.id)).toHaveLength(3);
  });

  it('un miembro común: no cambia quién escribe ni quién edita; con la info cerrada, tampoco los temporales', async () => {
    const { thread, g } = await inboxGroup('wgs-inbox-member');
    await inboxDemoteMe(thread.id, g());
    const announce = await inboxPost(thread.id, { action: 'groupSettings', announce: true });
    expect(announce.status).toBe(403);
    expect(announce.data.error).toBe('not_group_admin');
    // Con la info abierta, los mensajes temporales sí.
    expect((await inboxPost(thread.id, { action: 'groupSettings', ephemeral: 86_400 })).status).toBe(200);
    expect(g().ephemeral).toBe(86_400);
    // Un admin cierra la info desde el teléfono: llega el aviso y ya no puede.
    const acc = (await getAccountById(thread.account_id))!;
    await ingestWhatsappEvents(acc, parseEvolutionWebhook({ event: 'groups.update', data: [{ id: thread.external_id, restrict: true, author: '15550101000@s.whatsapp.net' }] }));
    expect(parseThreadInfo(((await getDb().prepare('SELECT info FROM inbox_threads WHERE id = ?').get(thread.id)) as { info: string }).info).locked).toBe(true);
    expect((await inboxNotices(thread.id)).at(-1)).toMatchObject({ t: 'locked', v: 1, by: { p: '15550101000' } });
    const eph = await inboxPost(thread.id, { action: 'groupSettings', ephemeral: 0 });
    expect(eph.status).toBe(403);
  });

  it('la foto: no deja una URL de afuera; el grupo de otra persona no se toca', async () => {
    const { thread } = await inboxGroup('wgs-inbox-photo');
    const bad = await inboxPost(thread.id, { action: 'groupSettings', picture: { url: 'https://example.test/a.png', mimetype: 'image/png' } });
    expect(bad.status).toBe(400);
    expect(bad.data.error).toBe('invalid_image');
    const other = await makeUser('wgs-inbox-other');
    session.user = { ...other, role: 'owner', apps: '*' };
    expect((await inboxPost(thread.id, { action: 'groupSettings', announce: true })).status).toBe(404);
  });
});

describe('Lines: ajustes del grupo', () => {
  it('desde zerosoft dejan el aviso; desde el teléfono también cambian las columnas', async () => {
    const { ws, n } = await line('wgs-lines');
    const [r] = await createGroups(ws, n.id, [{ name: 'Clientes', phones: ['5491100000002'] }]);
    const chatId = r.chatId!;
    const dto = await updateGroupSettings(ws, chatId, { announce: true });
    expect(dto.announce).toBe(true);
    expect(dto.selfRole).toBe('superadmin');
    const sys = async () =>
      ((await getDb().prepare("SELECT meta FROM groups_messages WHERE chat_id = ? AND direction = 'system' ORDER BY created_at").all(chatId)) as Array<{ meta: string }>)
        .map((m) => (JSON.parse(m.meta) as { sys: { t: string; v?: number } }).sys)
        .filter((e) => e.t !== 'create');
    expect(await sys()).toEqual([expect.objectContaining({ t: 'announce', v: 1 })]);
    // Lo mismo otra vez: sin aviso nuevo.
    await updateGroupSettings(ws, chatId, { announce: true });
    expect(await sys()).toHaveLength(1);

    const provChat = (await getDb().prepare('SELECT provider_chat_id FROM groups_chats WHERE id = ?').get(chatId)) as { provider_chat_id: string };
    await ingestEvents(n, parseEvolutionWebhook({ event: 'groups.update', data: [{ id: provChat.provider_chat_id, announce: false, restrict: true, author: '5491100000002@s.whatsapp.net' }] }));
    const after = (await getChat(ws, chatId))!;
    expect(after).toMatchObject({ announce: false, locked: true });
    expect((await sys()).map((e) => e.t)).toEqual(['announce', 'announce', 'locked']);
  });

  it('una línea que es miembro común: 403 para quién escribe; con la info cerrada, la foto y los temporales tampoco', async () => {
    const { ws, n } = await line('wgs-lines-member');
    const [r] = await createGroups(ws, n.id, [{ name: 'Proveedores', phones: ['5491100000002'] }]);
    const chatId = r.chatId!;
    await getDb().prepare("UPDATE groups_members SET role = 'member' WHERE chat_id = ? AND phone = ?").run(chatId, ME);
    expect((await getChat(ws, chatId))!.selfRole).toBe('member');
    await expect(updateGroupSettings(ws, chatId, { locked: true })).rejects.toMatchObject({ code: 'not_group_admin', status: 403 });
    await expect(updateGroupSettings(ws, chatId, { ephemeral: 86_400 })).resolves.toMatchObject({ ephemeral: 86_400 });
    await getDb().prepare('UPDATE groups_chats SET locked = 1 WHERE id = ?').run(chatId);
    await expect(updateGroupSettings(ws, chatId, { ephemeral: 0 })).rejects.toMatchObject({ code: 'not_group_admin' });
    await expect(updateGroupSettings(ws, chatId, { picture: null })).rejects.toMatchObject({ code: 'not_group_admin' });
  });
});
