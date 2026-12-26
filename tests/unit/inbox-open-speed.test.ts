/**
 * Abrir un chat (Inbox: GET /api/inbox/threads/<id>; Lines: los mensajes del chat) no encadena idas a la base ni
 * recorre todos los mensajes o chats de la persona. En Turso cada ida es una vuelta de red: lo que se nota es
 * cuántas van una detrás de otra (el camino crítico). Con una espera fija por ida, las que salen juntas forman una
 * "ola"; el test acota las olas, mira el plan de cada consulta y que la respuesta sea la misma que arman las piezas
 * una por una. Con el proveedor falso; números, nombres y textos inventados.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { InValue } from '@libsql/client';
import { ensureMigrated, getClient, getDb } from '@/lib/db';
import { connectWhatsapp, ingestWhatsappEvents } from '@/lib/inbox/whatsapp';
import { getAccount, getThread, getThreadRow, listMessages, listPinnedMessages, listScheduled, type AccountRow } from '@/lib/inbox/core';
import { inboxChatLines } from '@/lib/inbox/same-chat';
import { waDetails } from '@/lib/inbox/wa-meta';
import { isInternalHandle, loadInternalSet } from '@/lib/internal-contacts';
import { dedupeLineMessages, mergedUnread } from '@/lib/same-chat';
import { connectNumber, createNumber, getNumberRowById, ingestEvents, listMessages as listLinesMessages } from '@/lib/groups';
import { resetFakeProvider } from '@/lib/groups-provider-fake';
import type { InboundEvent } from '@/lib/groups-provider';
import { planOf, recording } from './read-probe';
import { makeUser } from './helpers';

const session = vi.hoisted(() => ({ user: null as null | Record<string, unknown> }));
vi.mock('@/lib/session', async (orig) => ({
  ...(await orig<typeof import('@/lib/session')>()),
  getCurrentUser: async () => session.user,
}));
// after(): lo que se deja para después de responder no cuenta en la apertura.
const deferred: Array<() => Promise<unknown>> = [];
vi.mock('next/server', async (orig) => ({
  ...(await orig<typeof import('next/server')>()),
  after: (job: (() => unknown) | Promise<unknown>) => {
    deferred.push(() => Promise.resolve(typeof job === 'function' ? job() : job).catch(() => null));
  },
}));
async function flush() {
  while (deferred.length) for (const job of deferred.splice(0)) await job();
}

beforeEach(() => {
  vi.stubEnv('GROUPS_FAKE', '1');
  vi.stubEnv('INBOX_FAKE', '1');
  resetFakeProvider();
  session.user = null;
  vi.spyOn(console, 'log').mockImplementation(() => {});
});
afterEach(async () => {
  await flush();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

/** Espera por ida a la base (la red hasta Turso). Las idas que salen a menos de RT/2 de la primera de su ola, juntas. */
const RT = 40;

/** Corre `fn` con RT ms de espera en cada ida a la base; cuenta las idas y las olas (idas encadenadas). */
async function waves(fn: () => Promise<unknown>): Promise<{ trips: number; waves: number; log: string }> {
  await ensureMigrated();
  const client = getClient() as unknown as Record<string, (...a: unknown[]) => unknown>;
  const execute = client.execute;
  const batch = client.batch;
  const starts: Array<{ at: number; sql: string }> = [];
  const t0 = performance.now();
  const sqlOf = (s: unknown) => (typeof s === 'string' ? s : String((s as { sql?: string })?.sql ?? ''));
  const delayed =
    (orig: (...a: unknown[]) => unknown, label: (a: unknown[]) => string) =>
    async (...a: unknown[]) => {
      starts.push({ at: performance.now() - t0, sql: label(a) });
      await new Promise((r) => setTimeout(r, RT));
      return orig.apply(client, a);
    };
  client.execute = delayed(execute, (a) => sqlOf(a[0]));
  client.batch = delayed(batch, (a) => `[batch] ${(a[0] as unknown[]).map(sqlOf).join(' ;; ')}`);
  try {
    await fn();
  } finally {
    client.execute = execute;
    client.batch = batch;
  }
  let count = 0;
  let waveStart = -Infinity;
  const log: string[] = [];
  for (const s of starts.sort((a, b) => a.at - b.at)) {
    if (s.at - waveStart >= RT / 2) {
      count++;
      waveStart = s.at;
    }
    log.push(`${count}\t${Math.round(s.at)}ms\t${s.sql.replace(/\s+/g, ' ').slice(0, 140)}`);
  }
  return { trips: starts.length, waves: count, log: log.join('\n') };
}

/**
 * Consultas cuyo plan recorre todo lo de la persona o del workspace: una tabla entera, o un índice que arranca por
 * owner_id / user_id usado solo por esa columna (todos sus mensajes o chats).
 */
async function wideReads(seen: Array<{ sql: string; args: InValue[] }>, allow: RegExp[] = []): Promise<string[]> {
  const out: string[] = [];
  for (const q of seen) {
    if (allow.some((re) => re.test(q.sql))) continue;
    const plan = await planOf(q.sql, q.args);
    const bad = plan.filter(
      (d) =>
        /^SCAN (inbox_|groups_)|^SCAN [a-z]+$/.test(d) ||
        /^SEARCH .*(inbox_messages|inbox_threads|groups_messages|groups_chats|\b[mst]\b) USING (COVERING )?INDEX \w+ \((owner_id|user_id)=\?\)$/.test(d),
    );
    if (bad.length) out.push(`${bad.join(' | ')} <= ${q.sql.replace(/\s+/g, ' ').slice(0, 160)}`);
  }
  return out;
}

const phone = (n: number) => `54911700${String(10_000 + n)}`;
const T = (i: number) => new Date(Date.UTC(2025, 0, 1, 12, 0, i)).toISOString();

function msg(chatId: string, over: Record<string, unknown>): InboundEvent {
  return {
    type: 'message',
    chatId,
    isGroup: chatId.endsWith('@g.us'),
    fromMe: false,
    senderPhone: chatId.endsWith('@s.whatsapp.net') ? chatId.replace(/@.*/, '') : phone(0),
    senderName: 'Contacto Prueba',
    body: 'hola',
    ...over,
  } as InboundEvent;
}

const GROUP = '120363011111111111@g.us';
const OTHER_GROUP = '120363022222222222@g.us';
const MEMBERS = Array.from({ length: 10 }, (_, i) => phone(i + 1));

/**
 * Dos cuentas de WhatsApp con el mismo grupo (el chat junta las dos), respuestas (una cita un mensaje que no está y
 * un 1:1 cita uno de otro grupo), integrantes guardados, fijados y un 1:1.
 */
async function inboxSetup(label: string): Promise<{ owner: string; accounts: AccountRow[]; group: string; dm: string }> {
  const u = await makeUser(label);
  session.user = { id: u.id, email: `${label}@test.local`, name: label, team: null, role: 'owner' };
  const { account: a1 } = await connectWhatsapp(u.id);
  const { account: a2 } = await connectWhatsapp(u.id, { add: true });
  const now = new Date().toISOString();
  for (const a of [a1, a2]) await getDb().prepare("UPDATE inbox_accounts SET status = 'connected', privacy_at = ? WHERE id = ?").run(now, a.id);
  const events = (k: number, from: number): InboundEvent[] =>
    Array.from({ length: 40 - from }, (_, j) => {
      const i = j + from;
      return msg(GROUP, {
        senderPhone: MEMBERS[i % MEMBERS.length],
        senderName: `Persona ${i % MEMBERS.length}`,
        providerMessageId: `g-${i}`,
        body: i % 7 === 0 ? `@${MEMBERS[(i + 1) % MEMBERS.length]} mirá esto` : `mensaje ${i}`,
        timestamp: T(i * 2 + k),
        fromMe: i % 11 === 0,
        ...(i % 5 === 4 ? { replyToProviderId: i % 10 === 9 ? 'no-esta' : `g-${i - 1}` } : {}),
      });
    });
  await ingestWhatsappEvents(a1, events(0, 0));
  await ingestWhatsappEvents(a2, events(1, 15));
  await ingestWhatsappEvents(a1, [msg(OTHER_GROUP, { providerMessageId: 'x-1', body: 'en otro grupo', timestamp: T(200) })]);
  const dmJid = `${MEMBERS[0]}@s.whatsapp.net`;
  await ingestWhatsappEvents(
    a1,
    Array.from({ length: 12 }, (_, i) => msg(dmJid, { providerMessageId: `d-${i}`, body: `privado ${i}`, timestamp: T(300 + i), ...(i === 3 ? { replyToProviderId: 'x-1' } : {}) })),
  );
  const info = JSON.stringify({ about: 'Un grupo de prueba', size: MEMBERS.length, participants: MEMBERS.map((p, i) => ({ phone: p, role: i ? 'member' : 'admin' })) });
  await getDb().prepare("UPDATE inbox_threads SET info = CASE WHEN kind = 'group' THEN ? ELSE info END, info_at = ? WHERE owner_id = ?").run(info, now, u.id);
  await getDb().prepare("UPDATE inbox_messages SET pinned_at = ? WHERE owner_id = ? AND external_id IN ('g-3', 'g-21')").run(now, u.id);
  const one = async (sql: string, ...args: string[]) => ((await getDb().prepare(sql).get(...args)) as { id: string }).id;
  const group = await one('SELECT id FROM inbox_threads WHERE account_id = ? AND external_id = ?', a1.id, GROUP);
  const dm = await one('SELECT id FROM inbox_threads WHERE account_id = ? AND external_id = ?', a1.id, dmJid);
  return { owner: u.id, accounts: [a1, a2], group, dm };
}

async function open(id: string, init?: RequestInit): Promise<Response> {
  const { GET } = await import('@/lib/routes/inbox/threads/[id]/route');
  return GET(new Request(`http://zerosoft.test/api/inbox/threads/${id}`, init), { params: Promise.resolve({ id }) });
}

/** El chat armado como antes, una pieza detrás de otra (la referencia de lo que tiene que devolver). */
async function sequentialDetail(owner: string, id: string) {
  const internal = await loadInternalSet(owner, { inboxOwner: owner });
  const row = await getThreadRow(owner, id);
  const lines = await inboxChatLines(owner, id);
  const one = await getThread(owner, id, internal);
  const thread = lines.length ? { ...one, lines, unread: mergedUnread(one.kind, lines) } : one;
  const page = await listMessages(owner, id);
  const scheduled = await listScheduled(owner, id);
  const account = row.channel === 'whatsapp' ? await getAccount(owner, row.account_id) : null;
  const wa = account ? await waDetails(owner, row, account) : null;
  if (wa) for (const p of wa.participants) if (!p.me && isInternalHandle(internal, p.phone)) p.internal = true;
  return JSON.parse(
    JSON.stringify({
      thread,
      messages: page.messages,
      more: page.more,
      cursor: page.cursor,
      scheduled,
      notes: row.notes,
      wa,
      ...(row.channel === 'whatsapp' ? { pinned: await listPinnedMessages(owner, id) } : {}),
    }),
  );
}

describe('abrir un chat de Inbox', () => {
  it('devuelve lo mismo que armar cada pieza por separado (grupo en dos cuentas y 1:1)', async () => {
    const { owner, group, dm } = await inboxSetup('inbox-open-same');
    for (const id of [group, dm]) {
      const res = await open(id);
      expect(res.status).toBe(200);
      const body = await res.json();
      // La presencia y lo que depende del reloj no cambian entre una y otra en el mismo segundo.
      expect(body).toEqual(await sequentialDetail(owner, id));
      if (id === group) {
        expect(body.thread.lines).toHaveLength(2);
        expect(body.pinned.length).toBe(2);
        expect(body.wa.participants.length).toBe(MEMBERS.length);
        expect(body.messages.some((m: { reply: unknown }) => m.reply)).toBe(true);
      } else {
        expect(body.messages.some((m: { reply?: { chat?: unknown } }) => m.reply?.chat)).toBe(true);
        // Los grupos en común no van en la apertura: el panel los pide aparte (?part=common).
        expect(body.wa.commonGroups).toBeUndefined();
        const { GET } = await import('@/lib/routes/inbox/threads/[id]/wa/route');
        const common = await GET(new Request(`http://zerosoft.test/api/inbox/threads/${id}/wa?part=common`), { params: Promise.resolve({ id }) });
        expect(common.status).toBe(200);
        expect((await common.json()).commonGroups.length).toBeGreaterThan(0);
      }
    }
  });

  it('pocas idas encadenadas: la versión y el chat se leen en pocas tandas', async () => {
    const { group, dm } = await inboxSetup('inbox-open-waves');
    for (const [id, max] of [
      [group, 7],
      [dm, 5],
    ] as const) {
      let res: Response | null = null;
      const w = await waves(async () => {
        res = await open(id);
      });
      expect(res!.status).toBe(200);
      // Antes: 20 olas un grupo y 15 un 1:1 (cada consulta esperaba a la anterior).
      expect(w.waves, w.log).toBeLessThanOrEqual(max);
    }
  });

  it('el chat abierto sin cambios responde 304 (su etiqueta lleva comas) y sin armar el chat', async () => {
    const { owner, group, dm } = await inboxSetup('inbox-open-304');
    // La etiqueta lleva el minuto (lib/inbox/revisions.ts: minuteBucket): con el reloj quieto, dos aperturas que
    // caen a los dos lados de un cambio de minuto no dan una etiqueta distinta (el 200 en vez de 304 del CI).
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      for (const id of [group, dm]) {
        const first = await open(id);
        expect(first.status).toBe(200);
        const etag = first.headers.get('etag')!;
        expect(etag).toContain(',');
        let again: Response | null = null;
        const w = await waves(async () => {
          again = await open(id, { headers: { 'if-none-match': etag } });
        });
        expect(again!.status).toBe(304);
        // Solo la versión: la fila del chat, lo interno y las otras cuentas (2 olas), nada del armado.
        expect(w.waves, w.log).toBeLessThanOrEqual(2);
        // Un mensaje nuevo cambia la versión.
        await getDb().prepare("UPDATE inbox_messages SET body = body || '!' WHERE id = (SELECT id FROM inbox_messages WHERE thread_id = ? LIMIT 1)").run(id);
        expect((await open(id, { headers: { 'if-none-match': etag } })).status).toBe(200);
      }
    } finally {
      vi.useRealTimers();
    }
    // "Escribiendo…" vence a los 25 s sin otro aviso: la etiqueta cambia y el chat se vuelve a armar (pasa a "en línea").
    const typingAt = new Date(Date.now() - 20_000).toISOString();
    await getDb().prepare("UPDATE inbox_threads SET presence = 'composing', presence_at = ? WHERE id = ? AND owner_id = ?").run(typingAt, dm, owner);
    const typing = await open(dm);
    expect((await typing.json()).thread.presence).toBe('typing');
    const tag = typing.headers.get('etag')!;
    expect((await open(dm, { headers: { 'if-none-match': tag } })).status).toBe(304);
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      vi.setSystemTime(Date.now() + 10_000);
      const later = await open(dm, { headers: { 'if-none-match': tag } });
      expect(later.status).toBe(200);
      expect((await later.json()).thread.presence).toBe('online');
    } finally {
      vi.useRealTimers();
    }
  });

  it('ninguna consulta recorre todos los mensajes o chats de la persona', async () => {
    const { group, dm } = await inboxSetup('inbox-open-plans');
    for (const id of [group, dm]) {
      const seen = await recording(() => open(id));
      // Ni los grupos en común (buscan el teléfono dentro de la info de cada grupo): van aparte, con el panel.
      expect(seen.some((q) => /info LIKE/.test(q.sql))).toBe(false);
      expect(await wideReads(seen)).toEqual([]);
    }
  });

  it('la página de mensajes (también la anterior y "ir a un mensaje") es la misma que ordenando todo junto', async () => {
    const { owner, group, dm } = await inboxSetup('inbox-open-pages');
    const ids = ((await getDb().prepare("SELECT id FROM inbox_threads WHERE owner_id = ? AND kind = 'group' AND external_id = ?").all(owner, GROUP)) as Array<{ id: string }>).map((r) => r.id);
    expect(ids).toHaveLength(2);
    type R = { id: string; external_id: string; from_me: number; sent_at: string; rid: number };
    const naive = async (threadIds: string[], limit: number, before?: { at: string; rid: number }) =>
      (await getDb()
        .prepare(
          `SELECT id, external_id, from_me, sent_at, rowid AS rid FROM inbox_messages WHERE thread_id IN (${threadIds.map(() => '?').join(',')}) AND owner_id = ? AND hidden_at IS NULL
           ${before ? 'AND sent_at <= ? AND (sent_at < ? OR rowid < ?)' : ''} ORDER BY sent_at DESC, rowid DESC LIMIT ?`,
        )
        .all(...threadIds, owner, ...(before ? [before.at, before.at, before.rid] : []), limit + 1)) as R[];
    const expected = (rows: R[], limit: number) =>
      dedupeLineMessages(rows.slice(0, limit).reverse(), (r) => r.external_id, (r) => r.from_me === 1).map((r) => r.id);

    // El mismo grupo en dos cuentas, de a 9: la primera página y la anterior.
    const merged = [group, ...ids.filter((x) => x !== group)];
    const first = await listMessages(owner, group, { limit: 9 });
    expect(first.messages.map((m) => m.id)).toEqual(expected(await naive(merged, 9), 9));
    const [at, rid] = first.cursor!.split('~');
    const older = await listMessages(owner, group, { limit: 9, before: first.cursor! });
    expect(older.messages.map((m) => m.id)).toEqual(expected(await naive(merged, 9, { at, rid: Number(rid) }), 9));
    expect(older.more).toBe(true);
    // Un chat solo (sin juntar) y el 1:1.
    const solo = await listMessages(owner, group, { limit: 5, merge: false });
    expect(solo.messages.map((m) => m.id)).toEqual((await naive([group], 5)).slice(0, 5).reverse().map((r) => r.id));
    const dmPage = await listMessages(owner, dm, { limit: 5 });
    expect(dmPage.messages.map((m) => m.id)).toEqual((await naive([dm], 5)).slice(0, 5).reverse().map((r) => r.id));

    // Ir a un mensaje: 40 anteriores y todo lo que sigue.
    const target = (await getDb().prepare("SELECT id, sent_at FROM inbox_messages WHERE thread_id = ? AND external_id = 'g-30'").get(group)) as { id: string; sent_at: string };
    const around = await listMessages(owner, group, { around: target.id });
    const all = (await getDb()
      .prepare(`SELECT id, external_id, from_me, sent_at, rowid AS rid FROM inbox_messages WHERE thread_id IN (?, ?) AND owner_id = ? AND hidden_at IS NULL ORDER BY sent_at ASC, rowid ASC`)
      .all(...merged, owner)) as R[];
    const before40 = all.filter((r) => r.sent_at < target.sent_at).map((r) => r.sent_at).sort().reverse()[39] ?? '';
    const want = dedupeLineMessages(all.filter((r) => r.sent_at >= before40), (r) => r.external_id, (r) => r.from_me === 1).map((r) => r.id);
    expect(around.messages.map((m) => m.id)).toEqual(want);
  });
});

describe('abrir un chat de Lines', () => {
  it('los mensajes por el índice del chat, también con el mismo grupo en dos líneas', async () => {
    const u = await makeUser('lines-open');
    session.user = { id: u.id, email: 'lines-open@test.local', name: 'lines', team: null, role: 'owner' };
    const numbers = [];
    for (let k = 0; k < 2; k++) {
      const n = await createNumber(u.id, u.id, { provider: 'fake' });
      await connectNumber(u.id, n.id);
      await getDb().prepare("UPDATE groups_numbers SET status = 'connected', phone = ? WHERE id = ?").run(phone(900 + k), n.id);
      numbers.push((await getNumberRowById(n.id))!);
    }
    const ev = (k: number, from: number): InboundEvent[] =>
      Array.from({ length: 25 - from }, (_, j) => {
        const i = j + from;
        return msg(GROUP, { senderPhone: MEMBERS[i % 5], senderName: `P${i % 5}`, providerMessageId: `g-${i}`, body: `m ${i}`, timestamp: T(i * 2 + k), ...(i % 5 === 4 ? { replyToProviderId: `g-${i - 1}` } : {}) });
      });
    await ingestEvents(numbers[0], ev(0, 0));
    await ingestEvents(numbers[1], ev(1, 8));
    const chats = ((await getDb().prepare('SELECT id FROM groups_chats WHERE user_id = ? ORDER BY rowid').all(u.id)) as Array<{ id: string }>).map((c) => c.id);
    expect(chats).toHaveLength(2);
    type R = { id: string; provider_message_id: string; direction: string; created_at: string; rn: number };
    const naive = async (ids: string[], limit: number) =>
      (
        (await getDb()
          .prepare(`SELECT id, provider_message_id, direction, created_at, rowid AS rn FROM groups_messages WHERE chat_id IN (${ids.map(() => '?').join(',')}) AND user_id = ? ORDER BY created_at DESC, rowid DESC LIMIT ?`)
          .all(...ids, u.id, limit)) as R[]
      ).reverse();
    const both = await listLinesMessages(u.id, chats[0], { limit: 7, chatIds: chats });
    expect(both.map((m) => m.id)).toEqual(dedupeLineMessages(await naive(chats, 7), (m) => m.provider_message_id, (m) => m.direction === 'out').map((m) => m.id));
    const one = await listLinesMessages(u.id, chats[1], { limit: 6 });
    expect(one.map((m) => m.id)).toEqual((await naive([chats[1]], 6)).map((m) => m.id));

    const { GET } = await import('@/lib/routes/groups/chats/[id]/messages/route');
    const seen = await recording(() => GET(new Request(`http://zerosoft.test/api/groups/chats/${chats[0]}/messages`), { params: Promise.resolve({ id: chats[0] }) }));
    expect(await wideReads(seen)).toEqual([]);
  });
});
