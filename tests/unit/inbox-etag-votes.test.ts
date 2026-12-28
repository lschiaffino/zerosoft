/**
 * El chat abierto de Inbox responde 304 si su versión no cambió (lib/inbox/revisions.ts). Lo que la pantalla muestra y
 * vive fuera de inbox_messages también tiene que cambiar la versión: el eco de un voto de encuesta (inbox_poll_votes)
 * y la apertura de un correo con confirmación de lectura (inbox_email_opens). Sin eso, la pantalla se quedaba con
 * "Esperando a WhatsApp" aunque el voto ya estaba confirmado. Proveedor falso, datos inventados.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getDb } from '@/lib/db';
import { connectWhatsapp, ingestWhatsappEvents } from '@/lib/inbox/whatsapp';
import { threadRev } from '@/lib/inbox/revisions';
import type { InboundEvent } from '@/lib/groups-provider';
import { makeUser } from './helpers';

const session = vi.hoisted(() => ({ user: null as null | Record<string, unknown> }));
vi.mock('@/lib/session', async (orig) => ({
  ...(await orig<typeof import('@/lib/session')>()),
  getCurrentUser: async () => session.user,
}));
vi.mock('next/server', async (orig) => ({
  ...(await orig<typeof import('next/server')>()),
  after: () => undefined,
}));

beforeEach(() => {
  vi.stubEnv('GROUPS_FAKE', '1');
  vi.stubEnv('INBOX_FAKE', '1');
  vi.spyOn(console, 'log').mockImplementation(() => {});
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

const GROUP = '120363099999999999@g.us';
const ANA = '5491100000001';

async function open(id: string, etag?: string): Promise<Response> {
  const { GET } = await import('@/lib/routes/inbox/threads/[id]/route');
  const init = etag ? { headers: { 'if-none-match': etag } } : undefined;
  return GET(new Request(`http://zerosoft.test/api/inbox/threads/${id}`, init), { params: Promise.resolve({ id }) });
}

describe('Inbox: la versión del chat abierto', () => {
  it('cambia con el eco de un voto propio y con un voto que llega, no solo con los mensajes', async () => {
    const u = await makeUser('etag-votes');
    session.user = { id: u.id, email: `${u.id}@test.local`, name: 'Etag', team: null, role: 'owner' };
    const { account } = await connectWhatsapp(u.id);
    await getDb().prepare("UPDATE inbox_accounts SET status = 'connected' WHERE id = ?").run(account.id);
    const pid = `poll-${u.id}`;
    const poll: InboundEvent[] = [
      {
        type: 'message',
        chatId: GROUP,
        isGroup: true,
        chatName: 'Votos',
        fromMe: false,
        senderPhone: ANA,
        senderName: 'Ana',
        providerMessageId: pid,
        body: '',
        poll: { question: 'Which time?', options: ['10:00', '11:00'], multi: true },
        timestamp: new Date().toISOString(),
      } as InboundEvent,
    ];
    await ingestWhatsappEvents(account, poll);
    const thread = (await getDb().prepare('SELECT t.id FROM inbox_threads t JOIN inbox_messages m ON m.thread_id = t.id WHERE m.external_id = ?').get(pid)) as { id: string };

    // La primera apertura puede cambiar el chat (lo marca leído): se abre hasta que se asienta.
    let tag = '';
    for (let i = 0; i < 4; i += 1) {
      const res = await open(thread.id, tag || undefined);
      if (res.status === 304) break;
      tag = res.headers.get('etag')!;
    }
    expect((await open(thread.id, tag)).status).toBe(304);

    // Llega el voto de Ana: el chat cambia.
    const before = await threadRev(u.id, thread.id);
    await ingestWhatsappEvents(account, [{ type: 'poll_vote', chatId: GROUP, pollProviderMessageId: pid, voterPhone: ANA, voterName: 'Ana', options: ['11:00'] } as InboundEvent]);
    expect(await threadRev(u.id, thread.id)).toBeGreaterThan(before!);
    const afterVote = await open(thread.id, tag);
    expect(afterVote.status).toBe(200);
    const tag2 = afterVote.headers.get('etag')!;
    expect(tag2).not.toBe(tag);

    // El eco de un voto propio (lo que confirma "Esperando a WhatsApp"): también.
    await ingestWhatsappEvents(account, [{ type: 'poll_vote', chatId: GROUP, pollProviderMessageId: pid, voterPhone: '', voterName: '', fromMe: true, options: ['10:00'] } as InboundEvent]);
    const afterEcho = await open(thread.id, tag2);
    expect(afterEcho.status).toBe(200);
    expect(afterEcho.headers.get('etag')).not.toBe(tag2);
  });

  it('cambia cuando se abre un correo con confirmación de lectura', async () => {
    const u = await makeUser('etag-opens');
    const { account } = await connectWhatsapp(u.id);
    const pid = `m-${u.id}`;
    await ingestWhatsappEvents(account, [
      { type: 'message', chatId: GROUP, isGroup: true, chatName: 'Correo', fromMe: true, senderPhone: '', senderName: '', providerMessageId: pid, body: 'hola', timestamp: new Date().toISOString() } as InboundEvent,
    ]);
    const row = (await getDb().prepare('SELECT id, thread_id FROM inbox_messages WHERE external_id = ?').get(pid)) as { id: string; thread_id: string };
    const { rememberOpenToken } = await import('@/lib/inbox/read-receipts');
    await rememberOpenToken({ owner: u.id, messageId: row.id, token: `tok-${u.id}`, sentAt: new Date().toISOString(), senderIp: '' });
    const before = await threadRev(u.id, row.thread_id);
    await getDb().prepare('UPDATE inbox_email_opens SET open_count = open_count + 1, last_open_at = ? WHERE token = ?').run(new Date().toISOString(), `tok-${u.id}`);
    expect(await threadRev(u.id, row.thread_id)).toBeGreaterThan(before!);
  });
});
