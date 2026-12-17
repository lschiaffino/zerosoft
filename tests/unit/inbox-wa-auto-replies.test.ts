/**
 * Inbox: mensajes automáticos de bienvenida y ausencia por número de WhatsApp (lib/inbox/wa-auto-replies.ts), las
 * mismas reglas que Lines (lib/wa-auto-reply-rules.ts). Con el WhatsApp falso; nombres y números inventados.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getDb } from '@/lib/db';
import { getThreadRow, listMessages, type AccountRow } from '@/lib/inbox/core';
import { connectWhatsapp, ingestWhatsappEvents } from '@/lib/inbox/whatsapp';
import { sendToThread } from '@/lib/inbox/send';
import { fakeSent, resetFakeProvider } from '@/lib/groups-provider-fake';
import { listInboxAutoReplies, runInboxAutoReplies, setInboxAutoReplies } from '@/lib/inbox/wa-auto-replies';
import { defaultAutoReplies, type AutoReplySettings } from '@/lib/wa-auto-reply-rules';
import { makeUser } from './helpers';

beforeEach(() => {
  vi.stubEnv('GROUPS_FAKE', '1');
  vi.stubEnv('INBOX_FAKE', '1');
  vi.stubEnv('RATE_LIMIT_DISABLED', 'true');
  resetFakeProvider();
  vi.spyOn(console, 'info').mockImplementation(() => undefined);
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

const fakeState = (id: string) => (globalThis as unknown as { __groupsFake: Map<string, { connectedAt: number | null }> }).__groupsFake.get(id);

async function number(label: string): Promise<{ owner: string; account: AccountRow }> {
  const u = await makeUser(label);
  const { account: acc } = await connectWhatsapp(u.id);
  await getDb().prepare("UPDATE inbox_accounts SET status = 'connected' WHERE id = ?").run(acc.id);
  const s = fakeState(`inbox-${acc.id}`);
  if (s) s.connectedAt = Date.now() - 5000;
  return { owner: u.id, account: { ...acc, status: 'connected' } };
}

let seq = 0;
function inbound(chatId: string, at: Date) {
  const group = chatId.endsWith('@g.us');
  return {
    type: 'message' as const,
    chatId,
    isGroup: group,
    fromMe: false,
    senderPhone: group ? '5491100072999' : chatId.replace(/@.*/, ''),
    senderName: 'Persona Prueba',
    providerMessageId: `iar-${Date.now()}-${seq++}`,
    body: 'hola',
    timestamp: at.toISOString(),
  };
}

const GREETING = 'Hola, gracias por escribir';
const AWAY = 'Ahora no estoy';
const base = (over: Partial<AutoReplySettings> = {}): AutoReplySettings => ({ ...defaultAutoReplies(), ...over });
const sentTo = (account: AccountRow, jid: string) => fakeSent(`inbox-${account.id}`).filter((s) => s.chatId === jid);

async function threadOf(owner: string, jid: string) {
  const t = (await getDb().prepare('SELECT id FROM inbox_threads WHERE owner_id = ? AND external_id = ?').get(owner, jid)) as { id: string };
  return getThreadRow(owner, t.id);
}

describe('Inbox: bienvenida y ausencia de WhatsApp', () => {
  it('bienvenida a quien escribe por primera vez, una vez; el chat sigue en Por responder y sin leer', async () => {
    const { owner, account } = await number('iauto-greet');
    const t0 = new Date();
    expect(await setInboxAutoReplies(owner, owner, account.id, base({ greetingOn: true, greetingText: GREETING }), new Date(t0.getTime() - 1000))).not.toBeNull();
    const jid = '5491100072001@s.whatsapp.net';
    await ingestWhatsappEvents(account, [inbound(jid, t0)]);
    const before = await threadOf(owner, jid);
    expect((await runInboxAutoReplies(new Date(t0.getTime() + 20_000))).sent).toBe(1);
    expect(sentTo(account, jid).map((s) => s.text)).toEqual([GREETING]);

    const after = await getThreadRow(owner, before.id);
    expect(after.last_from_me).toBe(0);
    expect(after.preview).toBe(before.preview);
    expect(after.unread).toBe(before.unread);
    const msgs = (await listMessages(owner, before.id)).messages;
    const out = msgs.find((m) => m.fromMe)!;
    expect(out.body).toBe(GREETING);
    expect(out.meta?.autoReply).toBe('greeting');

    // Otra corrida sin nada nuevo, y un segundo mensaje enseguida: nada.
    expect((await runInboxAutoReplies(new Date(t0.getTime() + 30_000))).sent).toBe(0);
    await ingestWhatsappEvents(account, [inbound(jid, new Date(t0.getTime() + 40_000))]);
    expect((await runInboxAutoReplies(new Date(t0.getTime() + 50_000))).sent).toBe(0);
    expect(sentTo(account, jid)).toHaveLength(1);
  });

  it('ausencia siempre: una vez cada 12 horas, y dos corridas a la vez mandan una', async () => {
    const { owner, account } = await number('iauto-away');
    const t0 = new Date();
    await setInboxAutoReplies(owner, owner, account.id, base({ awayOn: true, awayText: AWAY, awayMode: 'always' }), new Date(t0.getTime() - 1000));
    const jid = '5491100072002@s.whatsapp.net';
    await ingestWhatsappEvents(account, [inbound(jid, t0)]);
    const at = new Date(t0.getTime() + 20_000);
    const [a, b] = await Promise.all([runInboxAutoReplies(at), runInboxAutoReplies(at)]);
    expect(a.sent + b.sent).toBe(1);
    await ingestWhatsappEvents(account, [inbound(jid, new Date(t0.getTime() + 60_000))]);
    expect((await runInboxAutoReplies(new Date(t0.getTime() + 90_000))).sent).toBe(0);
    expect(sentTo(account, jid).map((s) => s.text)).toEqual([AWAY]);
  });

  it('nunca a grupos, a contactos internos ni si ya contestaste', async () => {
    const { owner, account } = await number('iauto-skip');
    const t0 = new Date();
    await setInboxAutoReplies(owner, owner, account.id, base({ awayOn: true, awayText: AWAY, awayMode: 'always' }), new Date(t0.getTime() - 1000));
    const group = '120363000000072003@g.us';
    const internal = '5491100072004@s.whatsapp.net';
    const answered = '5491100072005@s.whatsapp.net';
    const { setInternalContact } = await import('@/lib/internal-contacts');
    await setInternalContact(owner, owner, '5491100072004', true);
    await ingestWhatsappEvents(account, [inbound(group, t0), inbound(internal, t0), inbound(answered, t0)]);
    const t = await threadOf(owner, answered);
    await sendToThread(owner, t.id, 'Ya te respondo');
    expect((await runInboxAutoReplies(new Date(t0.getTime() + 20_000))).sent).toBe(0);
    expect(fakeSent(`inbox-${account.id}`).filter((s) => s.text === AWAY)).toHaveLength(0);
  });

  it('si el envío falla, la reserva se devuelve; los ajustes son de cada persona', async () => {
    const { owner, account } = await number('iauto-fail');
    const other = await number('iauto-other');
    const t0 = new Date();
    await setInboxAutoReplies(owner, owner, account.id, base({ greetingOn: true, greetingText: GREETING }), new Date(t0.getTime() - 1000));
    const jid = '5491100072007@s.whatsapp.net';
    await ingestWhatsappEvents(account, [inbound(jid, t0)]);
    const res = await runInboxAutoReplies(new Date(t0.getTime() + 20_000), Date.now() + 10_000, async () => {
      throw new Error('down');
    });
    expect(res.failed).toBe(1);
    const t = await threadOf(owner, jid);
    expect(await getDb().prepare('SELECT 1 FROM inbox_wa_auto_sent WHERE thread_id = ?').get(t.id)).toBeUndefined();

    // Otra persona no pisa el número ajeno aunque mande su id.
    await setInboxAutoReplies(other.owner, other.owner, account.id, base({ greetingOn: true, greetingText: 'otro' }));
    const [mine] = await listInboxAutoReplies(owner, [account.id]);
    expect(mine.settings.greetingText).toBe(GREETING);
  });
});
