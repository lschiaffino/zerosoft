/**
 * Archivados del teléfono para chats que todavía no estaban (lib/wa-archive-pending.ts), en Inbox y en Lines: quedan
 * anotados y se aplican cuando el chat aparece (también por un lid cuyo teléfono se aprende después), salvo que un
 * mensaje posterior lo haya sacado de Archivados. Con el WhatsApp falso; nombres y números inventados.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getDb } from '@/lib/db';
import { listThreads, type AccountRow } from '@/lib/inbox/core';
import { connectWhatsapp, ingestWhatsappEvents } from '@/lib/inbox/whatsapp';
import { resetFakeProvider } from '@/lib/groups-provider-fake';
import { connectNumber, createNumber, getNumberRowById, ingestEvents, type NumberRow } from '@/lib/groups';
import { PENDING_BACKOFF_MS, newerThanNotice, rememberPhoneArchive, runPendingArchives } from '@/lib/wa-archive-pending';
import { makeUser } from './helpers';

beforeEach(() => {
  vi.stubEnv('GROUPS_FAKE', '1');
  vi.stubEnv('INBOX_FAKE', '1');
  vi.stubEnv('RATE_LIMIT_DISABLED', 'true');
  resetFakeProvider();
});
afterEach(() => vi.unstubAllEnvs());

const later = () => Date.now() + 2 * 60_000;

function inbound(chatId: string, timestamp: string, over: Record<string, unknown> = {}) {
  return {
    type: 'message' as const,
    chatId,
    isGroup: false,
    fromMe: false,
    senderPhone: chatId.replace(/@.*/, ''),
    senderName: 'Lucía Prueba',
    providerMessageId: `m-${Math.random().toString(36).slice(2)}`,
    body: 'hola',
    timestamp,
    ...over,
  };
}

async function inboxSetup(label: string): Promise<{ owner: string; account: AccountRow }> {
  const u = await makeUser(label);
  const { account } = await connectWhatsapp(u.id);
  await getDb().prepare("UPDATE inbox_accounts SET status = 'connected' WHERE id = ?").run(account.id);
  return { owner: u.id, account: { ...account, status: 'connected' } };
}

async function linesSetup(label: string): Promise<{ ws: string; number: NumberRow }> {
  const u = await makeUser(label);
  const n = await createNumber(u.id, u.id, { provider: 'fake' });
  await connectNumber(u.id, n.id);
  await getDb().prepare("UPDATE groups_numbers SET status = 'connected' WHERE id = ?").run(n.id);
  return { ws: u.id, number: (await getNumberRowById(n.id))! };
}

async function pending(app: string, accountId: string) {
  return (await getDb().prepare('SELECT jid, archived, attempts FROM wa_archive_pending WHERE app = ? AND account_id = ?').all(app, accountId)) as Array<{
    jid: string;
    archived: number;
    attempts: number;
  }>;
}

const OLD = '2026-11-01T12:00:00.000Z';

describe('Inbox: archivado del teléfono antes que el chat', () => {
  it('queda anotado y se aplica cuando el chat llega con el historial', async () => {
    const { owner, account } = await inboxSetup('wa-pend-a');
    const jid = '5491100005101@s.whatsapp.net';
    await ingestWhatsappEvents(account, [{ type: 'archive', chatId: jid, archived: true }]);
    expect(await pending('inbox', account.id)).toEqual([{ jid, archived: 1, attempts: 0 }]);
    // El mismo aviso otra vez no cambia la fila.
    await ingestWhatsappEvents(account, [{ type: 'archive', chatId: jid, archived: true }]);
    expect(await pending('inbox', account.id)).toHaveLength(1);

    // Todavía no está el chat: espera y reintenta más tarde.
    let r = await runPendingArchives({ now: later() });
    expect(r.waiting).toBeGreaterThanOrEqual(1);
    expect((await pending('inbox', account.id))[0].attempts).toBe(1);

    await ingestWhatsappEvents(account, [inbound(jid, OLD)], { history: true });
    const [t0] = await listThreads(owner);
    expect(t0.archived).toBe(false);
    r = await runPendingArchives({ now: Date.now() + 10 * 60_000 });
    expect(r.applied).toBeGreaterThanOrEqual(1);
    expect(await pending('inbox', account.id)).toEqual([]);
    expect(await listThreads(owner)).toHaveLength(0);
    expect(await listThreads(owner, { view: 'archived' })).toHaveLength(1);
  });

  it('un mensaje posterior al aviso gana: el chat queda en la bandeja', async () => {
    const { owner, account } = await inboxSetup('wa-pend-b');
    const jid = '5491100005102@s.whatsapp.net';
    await ingestWhatsappEvents(account, [{ type: 'archive', chatId: jid, archived: true }]);
    await ingestWhatsappEvents(account, [inbound(jid, new Date(Date.now() + 5000).toISOString())]);
    const r = await runPendingArchives({ now: later() });
    expect(r.applied).toBe(0);
    expect(await pending('inbox', account.id)).toEqual([]);
    const [t] = await listThreads(owner);
    expect(t.archived).toBe(false);
  });

  it('por un lid sin teléfono conocido: se aplica cuando la libreta aprende el par', async () => {
    const { owner, account } = await inboxSetup('wa-pend-c');
    const phone = '5491100005103';
    const lid = '204700000005103';
    await ingestWhatsappEvents(account, [inbound(`${phone}@s.whatsapp.net`, OLD)], { history: true });
    await ingestWhatsappEvents(account, [{ type: 'archive', chatId: `${lid}@lid`, archived: true }]);
    expect(await pending('inbox', account.id)).toEqual([{ jid: `${lid}@lid`, archived: 1, attempts: 0 }]);
    await ingestWhatsappEvents(account, [{ type: 'contact', chatId: `${phone}@s.whatsapp.net`, name: 'Martín Ejemplo', lid, phone }]);
    const r = await runPendingArchives({ now: later() });
    expect(r.applied).toBeGreaterThanOrEqual(1);
    expect(await listThreads(owner)).toHaveLength(0);
  });

  it('vence después del último reintento', async () => {
    const { account } = await inboxSetup('wa-pend-d');
    await rememberPhoneArchive('inbox', account.id, '5491100005104@s.whatsapp.net', true, Date.now());
    let now = Date.now();
    for (let i = 0; i <= PENDING_BACKOFF_MS.length; i++) {
      now += (PENDING_BACKOFF_MS[i] ?? 0) + 60_000;
      await runPendingArchives({ now });
    }
    expect(await pending('inbox', account.id)).toEqual([]);
  });
});

describe('Lines: archivado del teléfono antes que el chat', () => {
  it('se aplica cuando el chat aparece', async () => {
    const { number } = await linesSetup('wa-pend-l');
    const jid = '5491100005201@s.whatsapp.net';
    await ingestEvents(number, [{ type: 'archive', chatId: jid, archived: true }]);
    expect(await pending('lines', number.id)).toEqual([{ jid, archived: 1, attempts: 0 }]);
    await ingestEvents(number, [inbound(jid, OLD, { history: true })]);
    const r = await runPendingArchives({ now: later() });
    expect(r.applied).toBeGreaterThanOrEqual(1);
    const chat = (await getDb().prepare('SELECT archived_at FROM groups_chats WHERE number_id = ? AND provider_chat_id = ?').get(number.id, jid)) as { archived_at: string | null };
    expect(chat.archived_at).toBeTruthy();
  });
});

describe('newerThanNotice', () => {
  it('compara la hora del último mensaje con la del aviso', () => {
    expect(newerThanNotice({ last_message_at: null }, OLD)).toBe(false);
    expect(newerThanNotice({ last_message_at: '2026-11-01 11:59:00' }, OLD)).toBe(false);
    expect(newerThanNotice({ last_message_at: '2026-11-01T12:00:05.000Z' }, OLD)).toBe(true);
  });
});
