/**
 * Estados de WhatsApp (historias de 24 h) en Lines y en Inbox (lib/wa-statuses.ts), con las formas que manda
 * Evolution para "status@broadcast" (ids, números y nombres inventados):
 * - texto con su fondo, foto con su pie, video; el borrado; lo del historial y lo que no es un estado no se guarda;
 * - se guardan por línea o cuenta, vencen a las 24 h, no abren chats, se agrupan por persona y quedan vistos;
 * - publicar uno de texto propio (WhatsApp falso).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getDb } from '@/lib/db';
import { connectWhatsapp, ingestWhatsappEvents, waProviderFor } from '@/lib/inbox/whatsapp';
import type { AccountRow } from '@/lib/inbox/core';
import { argbToHex, parseEvolutionWebhook } from '@/lib/groups-provider-bridge';
import { resetFakeProvider } from '@/lib/groups-provider-fake';
import { connectNumber, createNumber, getNumberRowById, ingestEvents, providerFor, type NumberRow } from '@/lib/groups';
import { listStatuses, markStatusesViewed, purgeExpiredStatuses, storeOwnTextStatus } from '@/lib/wa-statuses';
import { firstUnviewed, groupStatuses, STATUS_TTL_MS, type StatusRow } from '@/lib/wa-statuses-core';
import { makeUser } from './helpers';

beforeEach(() => {
  vi.stubEnv('GROUPS_FAKE', '1');
  vi.stubEnv('INBOX_FAKE', '1');
  vi.stubEnv('RATE_LIMIT_DISABLED', 'true');
  resetFakeProvider();
  vi.spyOn(console, 'info').mockImplementation(() => undefined);
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

const upsert = (data: Record<string, unknown>) => ({ event: 'messages.upsert', instance: 'zs-test', data });
const secs = (msAgo: number) => Math.floor((Date.now() - msAgo) / 1000);

function textStatus(id: string, phone: string, body: string, msAgo = 60_000, extra: Record<string, unknown> = {}) {
  return upsert({
    key: { remoteJid: 'status@broadcast', fromMe: false, id, participant: `${phone}@s.whatsapp.net` },
    pushName: 'Lucía Prueba',
    message: { extendedTextMessage: { text: body, backgroundArgb: 4280253183 } },
    messageTimestamp: secs(msAgo),
    ...extra,
  });
}

describe('el webhook: las formas que manda Evolution', () => {
  it('un estado de texto trae su autor, su fondo y su hora', () => {
    const [ev] = parseEvolutionWebhook(textStatus('st-1', '5491100007001', 'Hola a todos'));
    expect(ev).toMatchObject({ type: 'story', chatId: 'status@broadcast', providerMessageId: 'st-1', fromMe: false, authorPhone: '5491100007001', authorName: 'Lucía Prueba', kind: 'text', body: 'Hola a todos', bg: '#1f7aff' });
    expect(Date.parse((ev as { timestamp: string }).timestamp)).toBeGreaterThan(Date.now() - 120_000);
  });

  it('una foto con su pie es un estado con archivo para bajar', () => {
    const [ev] = parseEvolutionWebhook(
      upsert({
        key: { remoteJid: 'status@broadcast', fromMe: false, id: 'st-img', participant: '5491100007002@s.whatsapp.net' },
        message: { imageMessage: { mimetype: 'image/jpeg', caption: 'En la playa', fileLength: 1200 } },
        messageTimestamp: secs(1000),
      }),
    );
    expect(ev).toMatchObject({ type: 'story', kind: 'image', body: 'En la playa', media: { type: 'image/jpeg', fetchRef: { providerMessageId: 'st-img', chatId: 'status@broadcast' } } });
  });

  it('un video es un estado de video; un lid sin teléfono queda como lid', () => {
    const [ev] = parseEvolutionWebhook(
      upsert({
        key: { remoteJid: 'status@broadcast', fromMe: false, id: 'st-vid', participant: '123456789012345@lid' },
        message: { videoMessage: { mimetype: 'video/mp4', fileLength: 5000 } },
        messageTimestamp: secs(1000),
      }),
    );
    expect(ev).toMatchObject({ type: 'story', kind: 'video', authorPhone: '', authorLid: '123456789012345' });
  });

  it('el borrado de un estado, el historial, las reacciones y los estados sin autor no son estados nuevos', () => {
    const revoke = parseEvolutionWebhook(
      upsert({
        key: { remoteJid: 'status@broadcast', fromMe: false, id: 'st-rv', participant: '5491100007001@s.whatsapp.net' },
        message: { protocolMessage: { type: 'REVOKE', key: { id: 'st-1' } } },
      }),
    );
    expect(revoke).toMatchObject([{ type: 'story', providerMessageId: 'st-1', revoked: true }]);
    expect(parseEvolutionWebhook({ event: 'messages.set', data: { messages: [textStatus('st-h', '5491100007001', 'viejo').data] } })).toEqual([]);
    expect(
      parseEvolutionWebhook(
        upsert({ key: { remoteJid: 'status@broadcast', fromMe: false, id: 'st-rx', participant: '5491100007001@s.whatsapp.net' }, message: { reactionMessage: { text: '❤️', key: { id: 'st-1' } } } }),
      ),
    ).toEqual([]);
    expect(parseEvolutionWebhook(upsert({ key: { remoteJid: 'status@broadcast', fromMe: false, id: 'st-na' }, message: { conversation: 'sin autor' } }))).toEqual([]);
  });

  it('el fondo ARGB pasa a #rrggbb', () => {
    expect(argbToHex(0xff25d366)).toBe('#25d366');
    expect(argbToHex('4280253183')).toBe('#1f7aff');
    expect(argbToHex(-1)).toBe('');
    expect(argbToHex('azul')).toBe('');
  });
});

describe('la lista por persona', () => {
  const row = (over: Partial<StatusRow>): StatusRow => ({
    id: 'x',
    account_id: 'a1',
    author: '5491100007001',
    author_name: '',
    from_me: 0,
    kind: 'text',
    body: 'hola',
    bg: '#1f7a5c',
    media_type: '',
    media_ref: '',
    posted_at: '2027-01-02T10:00:00.000Z',
    expires_at: '2027-01-03T10:00:00.000Z',
    viewed_at: null,
    ...over,
  });

  it('propios arriba, con algo sin ver en Recientes y los vistos del todo en Vistos', () => {
    const list = groupStatuses(
      [
        row({ id: 'm1', from_me: 1, author: '' }),
        row({ id: 'a1', author: '111', author_name: 'Ana', posted_at: '2027-01-02T09:00:00.000Z', viewed_at: '2027-01-02T09:30:00.000Z' }),
        row({ id: 'a2', author: '111', author_name: 'Ana', posted_at: '2027-01-02T11:00:00.000Z' }),
        row({ id: 'b1', author: '222', contact_name: 'Beto Libreta', author_name: 'Beto', viewed_at: '2027-01-02T10:05:00.000Z' }),
        row({ id: 'c1', author: '333', kind: 'image', media_ref: '{}', media_type: 'image/jpeg', bg: 'x' }),
      ],
      (r) => `/m/${r.id}`,
      '',
    );
    expect(list.mine?.items.map((i) => i.id)).toEqual(['m1']);
    expect(list.recent.map((p) => p.author)).toEqual(['111', '333']);
    expect(list.viewed.map((p) => [p.author, p.name])).toEqual([['222', 'Beto Libreta']]);
    const ana = list.recent[0];
    expect(ana.items.map((i) => i.id)).toEqual(['a1', 'a2']);
    expect(firstUnviewed(ana)).toBe(1);
    expect(list.recent[1]).toMatchObject({ name: '+333', items: [{ kind: 'image', mediaUrl: '/m/c1', bg: '' }] });
  });
});

async function linesSetup(label: string): Promise<{ ws: string; number: NumberRow }> {
  const u = await makeUser(label);
  const n = await createNumber(u.id, u.id, { provider: 'fake' });
  await connectNumber(u.id, n.id);
  const st = (globalThis as unknown as { __groupsFake: Map<string, { connectedAt: number | null }> }).__groupsFake.get(n.id);
  if (st) st.connectedAt = Date.now() - 5000;
  await getDb().prepare("UPDATE groups_numbers SET status = 'connected' WHERE id = ?").run(n.id);
  return { ws: u.id, number: (await getNumberRowById(n.id))! };
}

async function inboxSetup(label: string): Promise<{ owner: string; account: AccountRow }> {
  const u = await makeUser(label);
  const { account } = await connectWhatsapp(u.id);
  await getDb().prepare("UPDATE inbox_accounts SET status = 'connected' WHERE id = ?").run(account.id);
  return { owner: u.id, account: { ...account, status: 'connected' } };
}

describe('Lines', () => {
  it('guarda los estados de la línea sin abrir chats, los marca vistos y los borra al vencer', async () => {
    const { ws, number } = await linesSetup('wa-st-l');
    await ingestEvents(number, parseEvolutionWebhook(textStatus('ls-1', '5491100007101', 'Primero', 120_000)));
    await ingestEvents(number, parseEvolutionWebhook(textStatus('ls-2', '5491100007101', 'Segundo', 60_000)));
    // Repetido (un reintento del webhook): no se guarda dos veces.
    await ingestEvents(number, parseEvolutionWebhook(textStatus('ls-2', '5491100007101', 'Segundo', 60_000)));
    // Uno de hace más de 24 h no entra.
    await ingestEvents(number, parseEvolutionWebhook(textStatus('ls-old', '5491100007102', 'Viejo', STATUS_TTL_MS + 60_000)));
    const chats = await getDb().prepare('SELECT COUNT(*) AS n FROM groups_chats WHERE number_id = ?').get(number.id);
    expect((chats as { n: number }).n).toBe(0);

    let list = await listStatuses('lines', [number.id], '');
    expect(list.recent).toHaveLength(1);
    expect(list.recent[0]).toMatchObject({ author: '5491100007101', name: 'Lucía Prueba', allViewed: false });
    expect(list.recent[0].items.map((i) => i.body)).toEqual(['Primero', 'Segundo']);
    // Otra línea (otro workspace) no los ve.
    const other = await linesSetup('wa-st-l2');
    expect((await listStatuses('lines', [other.number.id], '')).recent).toHaveLength(0);
    expect(await markStatusesViewed('lines', [other.number.id], list.recent[0].items.map((i) => i.id))).toBe(0);

    expect(await markStatusesViewed('lines', [number.id], list.recent[0].items.map((i) => i.id))).toBe(2);
    list = await listStatuses('lines', [number.id], '');
    expect(list.recent).toHaveLength(0);
    expect(list.viewed.map((p) => p.author)).toEqual(['5491100007101']);

    // Borrado por quien lo publicó.
    await ingestEvents(
      number,
      parseEvolutionWebhook(upsert({ key: { remoteJid: 'status@broadcast', fromMe: false, id: 'rv', participant: '5491100007101@s.whatsapp.net' }, message: { protocolMessage: { type: 'REVOKE', key: { id: 'ls-1' } } } })),
    );
    expect((await listStatuses('lines', [number.id], '')).viewed[0].items.map((i) => i.body)).toEqual(['Segundo']);

    // Vencido: la lista no lo muestra y la purga lo borra.
    expect((await listStatuses('lines', [number.id], '', Date.now() + STATUS_TTL_MS)).viewed).toHaveLength(0);
    expect(await purgeExpiredStatuses(Date.now() + STATUS_TTL_MS)).toBeGreaterThanOrEqual(1);
    expect(((await getDb().prepare('SELECT COUNT(*) AS n FROM wa_statuses WHERE account_id = ?').get(number.id)) as { n: number }).n).toBe(0);
    void ws;
  });

  it('publicar uno de texto propio queda en "Mi estado"', async () => {
    const { ws, number } = await linesSetup('wa-st-lp');
    const provider = providerFor(number);
    const { providerMessageId } = await provider.postTextStatus!('Hoy abrimos a las 10', '#5a3d8a');
    await storeOwnTextStatus('lines', { accountId: number.id, scopeId: ws }, providerMessageId, 'Hoy abrimos a las 10', '#5a3d8a');
    // El eco del webhook con el mismo id no lo repite.
    await ingestEvents(number, [{ type: 'story', chatId: 'status@broadcast', providerMessageId, fromMe: true, authorPhone: '', authorName: '', kind: 'text', body: 'Hoy abrimos a las 10' }]);
    const list = await listStatuses('lines', [number.id], '');
    expect(list.mine?.items).toMatchObject([{ body: 'Hoy abrimos a las 10', bg: '#5a3d8a', viewed: true }]);
    expect(list.recent).toHaveLength(0);
  });
});

describe('Inbox', () => {
  it('guarda los estados de la cuenta con el nombre del chat 1:1 si lo hay', async () => {
    const { account } = await inboxSetup('wa-st-i');
    const phone = '5491100007201';
    await ingestWhatsappEvents(account, [
      { type: 'message', chatId: `${phone}@s.whatsapp.net`, isGroup: false, fromMe: false, senderPhone: phone, senderName: 'Perfil', providerMessageId: 'im-1', body: 'hola', timestamp: new Date().toISOString() },
    ]);
    await getDb().prepare('UPDATE inbox_threads SET title = ? WHERE account_id = ? AND external_id = ?').run('Marta Libreta', account.id, `${phone}@s.whatsapp.net`);
    await ingestWhatsappEvents(account, parseEvolutionWebhook(textStatus('is-1', phone, 'Estado de Marta')));
    const list = await listStatuses('inbox', [account.id], '');
    expect(list.recent).toHaveLength(1);
    expect(list.recent[0]).toMatchObject({ author: phone, name: 'Marta Libreta', items: [{ body: 'Estado de Marta', viewed: false }] });
    // No abre un chat "status@broadcast".
    expect(await getDb().prepare("SELECT 1 FROM inbox_threads WHERE account_id = ? AND external_id = 'status@broadcast'").get(account.id)).toBeUndefined();
    const provider = waProviderFor(account);
    expect(typeof provider.postTextStatus).toBe('function');
  });
});
