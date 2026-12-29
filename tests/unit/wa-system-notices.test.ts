import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getDb } from '@/lib/db';
import { resetFakeProvider } from '@/lib/groups-provider-fake';
import { parseEvolutionWebhook } from '@/lib/groups-provider-bridge';
import { connectNumber, createNumber, getNumberRowById, ingestEvents, type NumberRow } from '@/lib/groups';
import { addMessage, getAccountById, listMessages, upsertThread } from '@/lib/inbox/core';
import { connectWhatsapp, ingestWhatsappEvents } from '@/lib/inbox/whatsapp';
import { noticeFromProtocol, noticeFromStub, noticePerson, paramPerson, stubName } from '@/lib/wa-system-notices';
import { groupEventId, groupEventMessage, noticeIcon, personLabel, showsInPreview, type WaGroupEvent } from '@/lib/wa-group-events';
import { noticeEvent, planNotice } from '@/lib/wa-group-system';
import type { InboundEvent } from '@/lib/groups-provider';
import { makeUser } from './helpers';

/**
 * Mensajes de sistema de WhatsApp (código de seguridad, mensajes temporales, llamadas perdidas, link de invitación…)
 * en Inbox y Lines: el parser de los stubs de Evolution (parche 0025), el texto y cómo se guardan.
 * Teléfonos, ids y nombres inventados.
 */

beforeEach(() => {
  vi.stubEnv('GROUPS_FAKE', '1');
  vi.stubEnv('GROUPS_PUSH_FAKE', '1');
  vi.stubEnv('RATE_LIMIT_DISABLED', 'true');
  resetFakeProvider();
});
afterEach(() => vi.unstubAllEnvs());

const ME = '15550000001';
const ANA = '15550001001';
const BETO = '15550001002';
const GROUP = '120363000999111@g.us';
const name = (p: { p: string; n?: string }) => personLabel(p, 'Alguien');

describe('stubs de WhatsApp → aviso (puro)', () => {
  it('el tipo llega como número, como texto numérico o como nombre', () => {
    expect(stubName(38)).toBe('E2E_IDENTITY_CHANGED');
    expect(stubName('72')).toBe('CHANGE_EPHEMERAL_SETTING');
    expect(stubName('call_missed_voice')).toBe('CALL_MISSED_VOICE');
    expect(stubName('CIPHERTEXT')).toBe('');
    expect(stubName(2)).toBe('');
    expect(stubName(null)).toBe('');
    expect(stubName({})).toBe('');
  });

  it('las personas: jid, lid, JSON de Baileys 7, y nada raro', () => {
    expect(noticePerson(`${ANA}@s.whatsapp.net`)).toBe(ANA);
    expect(noticePerson(`${ANA}:12@s.whatsapp.net`)).toBe(ANA);
    expect(noticePerson('123456789012345@lid')).toBe('123456789012345@lid');
    expect(noticePerson(GROUP)).toBe('');
    expect(noticePerson('hola')).toBe('');
    expect(noticePerson(42)).toBe('');
    expect(paramPerson(JSON.stringify({ id: '123456789012345@lid', phoneNumber: `${ANA}@s.whatsapp.net`, admin: null }))).toBe(ANA);
    expect(paramPerson(JSON.stringify({ id: '123456789012345@lid' }))).toBe('123456789012345@lid');
    // El jid crudo que una vez rompió un JSON.parse en Evolution, y JSON roto: nunca rompe.
    expect(paramPerson(`${BETO}@s.whatsapp.net`)).toBe(BETO);
    expect(paramPerson('{"id":')).toBe('');
    expect(paramPerson('{}')).toBe('');
    expect(paramPerson('[1,2]')).toBe('');
  });

  it('cada tipo de stub', () => {
    const g = (type: unknown, params: unknown[] = [], actor = ANA) => noticeFromStub(type, params, actor, true);
    const d = (type: unknown, params: unknown[] = [], actor = ANA) => noticeFromStub(type, params, actor, false);
    expect(g('GROUP_CREATE', ['  Asado  del sábado '])).toEqual({ t: 'create', by: ANA, subject: 'Asado del sábado' });
    expect(g('GROUP_CHANGE_SUBJECT', ['Nuevo nombre'])).toEqual({ t: 'subject', by: ANA, subject: 'Nuevo nombre' });
    expect(g('GROUP_CHANGE_SUBJECT', [])).toBeNull();
    expect(g('GROUP_CHANGE_ICON', ['123'])).toEqual({ t: 'icon', by: ANA, v: 1 });
    expect(g('GROUP_CHANGE_ICON', [])).toEqual({ t: 'icon', by: ANA, v: 0 });
    expect(g('GROUP_CHANGE_INVITE_LINK')).toEqual({ t: 'inviteLink', by: ANA });
    expect(g('GROUP_CHANGE_DESCRIPTION', ['x'])).toEqual({ t: 'description', by: ANA });
    expect(g('GROUP_CHANGE_ANNOUNCE', ['on'])).toEqual({ t: 'announce', by: ANA, v: 1 });
    expect(g('GROUP_CHANGE_RESTRICT', ['off'])).toEqual({ t: 'locked', by: ANA, v: 0 });
    expect(g('GROUP_CHANGE_RESTRICT', ['quizás'])).toBeNull();
    expect(g('GROUP_MEMBERSHIP_JOIN_APPROVAL_MODE', ['on'])).toEqual({ t: 'approval', by: ANA, v: 1 });
    expect(g('GROUP_MEMBER_ADD_MODE', ['all_member_add'])).toEqual({ t: 'addMode', by: ANA, v: 1 });
    expect(g('GROUP_MEMBER_ADD_MODE', ['admin_add'])).toEqual({ t: 'addMode', by: ANA, v: 0 });
    expect(g(27, [JSON.stringify({ id: '1@lid', phoneNumber: `${BETO}@s.whatsapp.net` })])).toEqual({ t: 'add', by: ANA, who: [BETO] });
    expect(g('GROUP_PARTICIPANT_REMOVE', [`${BETO}@s.whatsapp.net`])).toEqual({ t: 'remove', by: ANA, who: [BETO] });
    expect(g('GROUP_PARTICIPANT_PROMOTE', [`${BETO}@s.whatsapp.net`])).toEqual({ t: 'promote', by: ANA, who: [BETO] });
    expect(g('GROUP_PARTICIPANT_DEMOTE', [`${BETO}@s.whatsapp.net`])).toEqual({ t: 'demote', by: ANA, who: [BETO] });
    expect(g('GROUP_PARTICIPANT_ADD', ['basura'])).toBeNull();
    expect(g('GROUP_PARTICIPANT_LEAVE', [`${BETO}@s.whatsapp.net`])).toEqual({ t: 'leave', by: BETO });
    expect(g('GROUP_PARTICIPANT_INVITE', [`${BETO}@s.whatsapp.net`])).toEqual({ t: 'join', by: BETO });
    expect(g('GROUP_PARTICIPANT_CHANGE_NUMBER', [`${BETO}@s.whatsapp.net`])).toEqual({ t: 'number', by: ANA, who: [BETO] });
    expect(d('INDIVIDUAL_CHANGE_NUMBER', ['no-es-un-jid'])).toEqual({ t: 'number', by: ANA });
    expect(d('INDIVIDUAL_CHANGE_NUMBER', [], 'me')).toBeNull();
    expect(d('E2E_IDENTITY_CHANGED', [`${ANA}@s.whatsapp.net`])).toEqual({ t: 'security', by: ANA });
    expect(g('E2E_IDENTITY_CHANGED', [`${BETO}@s.whatsapp.net`], 'me')).toEqual({ t: 'security', by: BETO });
    expect(d('E2E_ENCRYPTED')).toEqual({ t: 'encrypted' });
    expect(d('E2E_ENCRYPTED_NOW')).toEqual({ t: 'encrypted' });
    expect(d('CALL_MISSED_VOICE')).toEqual({ t: 'missedCall', v: 0 });
    expect(d('CALL_MISSED_VIDEO')).toEqual({ t: 'missedCall', v: 1 });
    expect(g('CALL_MISSED_GROUP_VOICE')).toEqual({ t: 'missedCall', v: 2 });
    expect(g('CALL_MISSED_GROUP_VIDEO')).toEqual({ t: 'missedCall', v: 3 });
    expect(d('BIZ_INTRO_TOP')).toEqual({ t: 'business', v: 0 });
    expect(d('BIZ_NAME_CHANGE')).toEqual({ t: 'business', v: 1 });
    expect(d('BIZ_MOVE_TO_CONSUMER_APP')).toEqual({ t: 'business', v: 2 });
    expect(d('BIZ_PRIVACY_MODE_TO_BSP')).toEqual({ t: 'business', v: 3 });
    expect(g('BIZ_INTRO_TOP')).toBeNull();
    expect(d('CHANGE_EPHEMERAL_SETTING', ['604800'])).toEqual({ t: 'ephemeral', by: ANA, v: 604800 });
    expect(d('CHANGE_EPHEMERAL_SETTING', ['0'], 'me')).toEqual({ t: 'ephemeral', by: 'me', v: 0 });
    expect(d('CHANGE_EPHEMERAL_SETTING', ['mucho'])).toBeNull();
    expect(d('BLOCK_CONTACT', ['true'])).toEqual({ t: 'blocked', by: 'me', v: 1 });
    expect(d('BLOCK_CONTACT', ['otra cosa'])).toBeNull();
    expect(g('EPHEMERAL_KEEP_IN_CHAT')).toEqual({ t: 'keep', by: ANA });
    expect(g('PINNED_MESSAGE_IN_CHAT', [], 'me')).toEqual({ t: 'pin', by: 'me' });
    // Los de grupo no salen en un 1:1, y lo desconocido tampoco.
    expect(d('GROUP_CREATE', ['x'])).toBeNull();
    expect(d('CIPHERTEXT')).toBeNull();
    expect(d('REVOKE')).toBeNull();
  });

  it('parámetros que no son una lista no rompen', () => {
    expect(noticeFromStub('GROUP_PARTICIPANT_ADD', 'no-es-lista', ANA, true)).toBeNull();
    expect(noticeFromStub('CALL_MISSED_VOICE', undefined, '', false)).toEqual({ t: 'missedCall', v: 0 });
  });

  it('protocolMessage EPHEMERAL_SETTING', () => {
    expect(noticeFromProtocol({ type: 'EPHEMERAL_SETTING', ephemeralExpiration: 86400 }, ANA)).toEqual({ t: 'ephemeral', by: ANA, v: 86400 });
    expect(noticeFromProtocol({ type: 3 }, 'me')).toEqual({ t: 'ephemeral', by: 'me', v: 0 });
    expect(noticeFromProtocol({ type: 'REVOKE', key: { id: 'x' } }, ANA)).toBeNull();
    expect(noticeFromProtocol(undefined, ANA)).toBeNull();
  });
});

describe('el texto y el ícono', () => {
  it('cada aviso nuevo tiene su clave', () => {
    const ana = { p: ANA, n: 'Ana' };
    const cases: Array<[WaGroupEvent, string]> = [
      [{ t: 'icon', by: ana, v: 0 }, 'iconRemoved'],
      [{ t: 'icon', by: { p: 'me' }, v: 1 }, 'iconMe'],
      [{ t: 'inviteLink', by: ana }, 'inviteLink'],
      [{ t: 'approval', by: { p: 'me' }, v: 1 }, 'approvalOnMe'],
      [{ t: 'approval', v: 0 }, 'approvalOffUnknown'],
      [{ t: 'addMode', by: ana, v: 1 }, 'addModeAll'],
      [{ t: 'addMode', by: ana, v: 0 }, 'addModeAdmins'],
      [{ t: 'security', by: ana }, 'security'],
      [{ t: 'security' }, 'securityUnknown'],
      [{ t: 'number', by: ana }, 'number'],
      [{ t: 'number', by: ana, who: [{ p: BETO }] }, 'numberTo'],
      [{ t: 'number' }, 'numberUnknown'],
      [{ t: 'encrypted' }, 'encrypted'],
      [{ t: 'missedCall', v: 0 }, 'missedVoice'],
      [{ t: 'missedCall', v: 1 }, 'missedVideo'],
      [{ t: 'missedCall', v: 3 }, 'missedGroupVideo'],
      [{ t: 'business', v: 3 }, 'businessMeta'],
      [{ t: 'pin', by: ana }, 'pinned'],
      [{ t: 'pin', by: { p: 'me' } }, 'pinnedMe'],
      [{ t: 'keep', by: ana }, 'kept'],
      [{ t: 'blocked', by: { p: 'me' }, v: 1 }, 'blockedMe'],
      [{ t: 'blocked', by: { p: 'me' }, v: 0 }, 'unblockedMe'],
      [{ t: 'ephemeral', by: ana, v: 604800 }, 'ephemeralOn'],
    ];
    for (const [e, key] of cases) expect(groupEventMessage(e, name).key, e.t).toBe(key);
    expect(groupEventMessage({ t: 'security', by: ana }, name).values).toEqual({ by: 'Ana' });
  });

  it('todas las claves existen en los tres idiomas', async () => {
    const keys = new Set<string>();
    const all: WaGroupEvent[] = [];
    for (const t of ['inviteLink', 'approval', 'addMode', 'security', 'number', 'encrypted', 'missedCall', 'business', 'pin', 'keep', 'blocked', 'icon'] as const) {
      for (const by of [undefined, { p: 'me' }, { p: ANA }]) for (const v of [0, 1, 2, 3]) all.push({ t, ...(by ? { by } : {}), v }, { t, ...(by ? { by } : {}), v, who: [{ p: BETO }] });
    }
    for (const e of all) keys.add(groupEventMessage(e, name).key);
    keys.add('changeTimer');
    for (const loc of ['en', 'es', 'pt']) {
      const json = (await import(`@/messages/${loc}/groups.json`)).default as { wa: { events: Record<string, string> } };
      for (const k of keys) expect(json.wa.events[k], `${loc}:${k}`).toBeTruthy();
    }
  });

  it('íconos y vista previa', () => {
    expect(noticeIcon({ t: 'ephemeral', v: 0 })).toBe('timer');
    expect(noticeIcon({ t: 'missedCall', v: 1 })).toBe('video');
    expect(noticeIcon({ t: 'missedCall', v: 0 })).toBe('call');
    expect(noticeIcon({ t: 'security' })).toBe('security');
    expect(noticeIcon({ t: 'encrypted' })).toBe('lock');
    expect(showsInPreview({ t: 'encrypted' })).toBe(false);
    expect(showsInPreview({ t: 'security' })).toBe(false);
    expect(showsInPreview({ t: 'missedCall', v: 0 })).toBe(true);
    expect(showsInPreview({ t: 'ephemeral', v: 0 })).toBe(true);
  });
});

describe('Evolution: el webhook con los avisos', () => {
  it('un stub en vivo (parche 0025) en un 1:1 es un aviso con el id del mensaje', () => {
    const ev = parseEvolutionWebhook({
      event: 'messages.upsert',
      data: { key: { remoteJid: `${ANA}@s.whatsapp.net`, fromMe: false, id: 'STUB1' }, messageTimestamp: 1766900000, messageStubType: 'E2E_IDENTITY_CHANGED', messageStubParameters: [`${ANA}@s.whatsapp.net`], zsSystem: true },
    });
    expect(ev).toEqual([{ type: 'notice', chatId: `${ANA}@s.whatsapp.net`, providerMessageId: 'STUB1', notice: { t: 'security', by: ANA }, at: new Date(1766900000 * 1000).toISOString() }]);
  });

  it('un stub de grupo con quién lo hizo, y el de un mensaje que no se pudo descifrar sigue siendo "missing"', () => {
    const [n] = parseEvolutionWebhook({
      event: 'messages.upsert',
      data: { key: { remoteJid: GROUP, fromMe: false, id: 'STUB2', participant: '99887766554433@lid', participantAlt: `${ANA}@s.whatsapp.net` }, messageStubType: 23, zsSystem: true },
    });
    expect(n).toMatchObject({ type: 'notice', chatId: GROUP, notice: { t: 'inviteLink', by: ANA } });
    const [m] = parseEvolutionWebhook({ event: 'messages.upsert', data: { key: { remoteJid: `${ANA}@s.whatsapp.net`, id: 'X' }, messageStubType: 'CIPHERTEXT', messageStubParameters: ['Bad MAC'], zsUndecryptable: true } });
    expect(m.type).toBe('missing');
  });

  it('protocolMessage EPHEMERAL_SETTING en vivo y en el historial', () => {
    const live = parseEvolutionWebhook({
      event: 'messages.upsert',
      data: { key: { remoteJid: `${ANA}@s.whatsapp.net`, fromMe: true, id: 'EPH1' }, message: { protocolMessage: { type: 'EPHEMERAL_SETTING', ephemeralExpiration: 604800 } }, messageTimestamp: 1766900000 },
    });
    expect(live).toMatchObject([{ type: 'notice', providerMessageId: 'EPH1', notice: { t: 'ephemeral', by: 'me', v: 604800 } }]);
    const past = parseEvolutionWebhook({
      event: 'messages.set',
      data: { messages: [{ key: { remoteJid: `${ANA}@s.whatsapp.net`, fromMe: false, id: 'EPH2' }, message: { protocolMessage: { type: 3, ephemeralExpiration: 0 } }, messageTimestamp: 1766800000 }] },
    });
    expect(past).toMatchObject([{ type: 'notice', history: true, notice: { t: 'ephemeral', by: ANA, v: 0 } }]);
  });

  it('el historial con stubs mezclados con mensajes', () => {
    const ev = parseEvolutionWebhook({
      event: 'messages.set',
      data: [
        { key: { remoteJid: `${ANA}@s.whatsapp.net`, fromMe: false, id: 'H1' }, messageStubType: 39, messageTimestamp: 1766700000, zsSystem: true },
        { key: { remoteJid: `${ANA}@s.whatsapp.net`, fromMe: false, id: 'H2' }, message: { conversation: 'hola' }, messageTimestamp: 1766700100 },
        { key: { remoteJid: `${ANA}@s.whatsapp.net`, fromMe: false, id: 'H3' }, messageStubType: 40, messageTimestamp: 1766700200 },
        { key: { remoteJid: `${ANA}@s.whatsapp.net`, fromMe: false, id: 'H4' }, messageStubType: 999, messageTimestamp: 1766700300 },
      ],
    });
    expect(ev.map((e) => (e.type === 'notice' ? e.notice.t : e.type))).toEqual(['encrypted', 'message', 'missedCall']);
  });

  it('la foto sacada del grupo (parche 0008)', () => {
    const [e] = parseEvolutionWebhook({ event: 'groups.update', data: [{ id: GROUP, picture: 'removed', author: `${ANA}@s.whatsapp.net` }] });
    expect(e).toMatchObject({ type: 'group', event: 'icon', removed: true });
  });

  it('un pin trae quién lo hizo', () => {
    const [e] = parseEvolutionWebhook({
      event: 'messages.upsert',
      data: { key: { remoteJid: `${ANA}@s.whatsapp.net`, fromMe: false, id: 'P1' }, message: { pinInChatMessage: { key: { id: 'TARGET' }, type: 1 } }, messageTimestamp: 1766900000 },
    });
    expect(e).toMatchObject({ type: 'pin', providerMessageId: 'TARGET', pinned: true, by: ANA });
  });
});

describe('cómo se guarda', () => {
  const base = { providerMessageId: 'S1', at: '2026-12-28T12:00:10.000Z' };
  it('un aviso de grupo que ya llega en vivo por otro evento se ignora en vivo; en el historial toma el id de siempre', () => {
    const notice = { t: 'leave' as const, by: BETO };
    expect(planNotice({ ...base, chatId: GROUP, notice }, ME)).toBeNull();
    const plan = planNotice({ ...base, chatId: GROUP, notice, history: true }, ME)!;
    expect(plan.id).toBe(groupEventId({ t: 'leave', by: { p: BETO } }, base.at, GROUP));
    expect(plan.bump).toBe(false);
    expect(plan.settings).toBe(false);
  });

  it('lo nuevo usa el id del mensaje; una llamada perdida en vivo sube el chat', () => {
    expect(planNotice({ ...base, chatId: GROUP, notice: { t: 'inviteLink', by: ANA } }, ME)).toMatchObject({ id: 'sys:wa:S1', bump: false });
    expect(planNotice({ ...base, chatId: `${ANA}@s.whatsapp.net`, notice: { t: 'missedCall', v: 0 } }, ME)).toMatchObject({ bump: true, settings: true });
    expect(planNotice({ ...base, chatId: `${ANA}@s.whatsapp.net`, notice: { t: 'missedCall', v: 0 }, history: true }, ME)).toMatchObject({ bump: false });
  });

  it('"me" y el teléfono propio son la cuenta', () => {
    expect(noticeEvent({ t: 'ephemeral', by: 'me', v: 0 }, ME)).toEqual({ t: 'ephemeral', by: { p: 'me' }, v: 0 });
    expect(noticeEvent({ t: 'add', by: 'me', who: [BETO] }, ME)).toEqual({ t: 'add', by: { p: 'me' }, who: [{ p: BETO }] });
    expect(noticeEvent({ t: 'remove', by: ANA, who: [ME] }, ME)).toEqual({ t: 'remove', by: { p: ANA }, who: [{ p: 'me' }] });
  });
});

const fakeState = (id: string) => (globalThis as unknown as { __groupsFake: Map<string, { connectedAt: number | null }> }).__groupsFake.get(id);

async function inboxAccount(label: string) {
  const u = await makeUser(label);
  const { account: a } = await connectWhatsapp(u.id);
  const s = fakeState(`inbox-${a.id}`);
  if (s) s.connectedAt = Date.now() - 5000;
  await getDb().prepare("UPDATE inbox_accounts SET status = 'connected', address = ? WHERE id = ?").run(ME, a.id);
  return (await getAccountById(a.id))!;
}

async function line(label: string): Promise<NumberRow> {
  const u = await makeUser(label);
  const n = await createNumber(u.id, u.id, { provider: 'fake', name: 'Ventas' });
  await connectNumber(u.id, n.id);
  const s = fakeState(n.id);
  if (s) s.connectedAt = Date.now() - 5000;
  await getDb().prepare("UPDATE groups_numbers SET status = 'connected', phone = ? WHERE id = ?").run(ME, n.id);
  return (await getNumberRowById(n.id))!;
}

const notice = (chatId: string, id: string, n: Extract<InboundEvent, { type: 'notice' }>['notice'], minutesAgo: number, history = false): InboundEvent => ({
  type: 'notice',
  chatId,
  providerMessageId: id,
  notice: n,
  at: new Date(Date.now() - minutesAgo * 60_000).toISOString(),
  ...(history ? { history: true } : {}),
});

describe('Inbox y Lines guardan los avisos', () => {
  it('Inbox: en el chat, sin repetir, sin no leídos; el de cifrado no es la vista previa', async () => {
    const account = await inboxAccount('wa-notices-inbox');
    const jid = `${ANA}@s.whatsapp.net`;
    const t = await upsertThread(account, { externalId: jid, kind: 'dm', title: 'Ana', handle: ANA });
    await addMessage(t, { externalId: 'm1', fromMe: false, body: 'hola', sentAt: new Date(Date.now() - 10 * 60_000).toISOString() });
    const before = ((await getDb().prepare('SELECT unread FROM inbox_threads WHERE id = ?').get(t.id)) as { unread: number }).unread;
    await ingestWhatsappEvents(account, [notice(jid, 'N1', { t: 'security', by: ANA }, 5), notice(jid, 'N1', { t: 'security', by: ANA }, 5), notice(jid, 'N2', { t: 'ephemeral', by: ANA, v: 86400 }, 4)]);
    const sys = (await listMessages(account.owner_id, t.id)).messages.filter((m) => m.mediaType === 'system');
    expect(sys.map((m) => (m.meta as { sys: WaGroupEvent }).sys.t)).toEqual(['security', 'ephemeral']);
    const row = (await getDb().prepare('SELECT preview, unread, info FROM inbox_threads WHERE id = ?').get(t.id)) as { preview: string; unread: number; info: string };
    expect(row.preview).toContain('"t":"ephemeral"');
    expect(row.unread).toBe(before);
    expect(JSON.parse(row.info || '{}').ephemeral).toBe(86400);
    // El de cifrado no pisa la vista previa.
    await ingestWhatsappEvents(account, [notice(jid, 'N3', { t: 'encrypted' }, 1)]);
    const after = (await getDb().prepare('SELECT preview FROM inbox_threads WHERE id = ?').get(t.id)) as { preview: string };
    expect(after.preview).toContain('"t":"ephemeral"');
  });

  it('Inbox: una llamada perdida en vivo abre el chat y queda como aviso', async () => {
    const account = await inboxAccount('wa-notices-call');
    const jid = `${BETO}@s.whatsapp.net`;
    await ingestWhatsappEvents(account, [{ type: 'call', chatId: jid, callId: 'C1', direction: 'in', status: 'missed', senderPhone: BETO, isVideo: true, timestamp: new Date().toISOString() }]);
    const t = (await getDb().prepare('SELECT id FROM inbox_threads WHERE account_id = ? AND external_id = ?').get(account.id, jid)) as { id: string };
    const sys = (await listMessages(account.owner_id, t.id)).messages.filter((m) => m.mediaType === 'system');
    expect((sys[0].meta as { sys: WaGroupEvent }).sys).toEqual({ t: 'missedCall', v: 1 });
  });

  it('Lines: en el chat, del historial también, y un pin deja "fijó un mensaje"', async () => {
    const n = await line('wa-notices-lines');
    const jid = `${ANA}@s.whatsapp.net`;
    await ingestEvents(n, [{ type: 'message', chatId: jid, isGroup: false, fromMe: false, senderPhone: ANA, senderName: 'Ana', providerMessageId: 'L1', body: 'hola', timestamp: new Date(Date.now() - 10 * 60_000).toISOString() }]);
    await ingestEvents(n, [notice(jid, 'LN1', { t: 'missedCall', v: 0 }, 5), notice(jid, 'LN1', { t: 'missedCall', v: 0 }, 5)]);
    await ingestEvents(n, [notice(jid, 'LN2', { t: 'encrypted' }, 20, true)], { history: true });
    await ingestEvents(n, [{ type: 'pin', chatId: jid, providerMessageId: 'L1', pinned: true, by: ANA, at: new Date().toISOString() }]);
    const rows = (await getDb()
      .prepare("SELECT meta FROM groups_messages WHERE number_id = ? AND direction = 'system' AND author_kind = 'wa' ORDER BY created_at")
      .all(n.id)) as Array<{ meta: string }>;
    expect(rows.map((r) => JSON.parse(r.meta).sys.t)).toEqual(['encrypted', 'missedCall', 'pin']);
    const chat = (await getDb().prepare('SELECT unread_count, last_message_preview FROM groups_chats WHERE number_id = ? AND provider_chat_id = ?').get(n.id, jid)) as { unread_count: number; last_message_preview: string };
    expect(chat.last_message_preview).toContain('"t":"pin"');
    expect(chat.unread_count).toBe(1);
  });
});
