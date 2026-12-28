/**
 * Lines: mensajes automáticos de bienvenida y ausencia por línea, como WhatsApp Business (lib/groups-auto-replies.ts y
 * las reglas de lib/wa-auto-reply-rules.ts). Con el WhatsApp falso; nombres y números inventados.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getDb } from '@/lib/db';
import { connectNumber, createNumber, getChatRow, getNumberRowById, ingestEvents, listMessages, sendMessage, type NumberRow } from '@/lib/groups';
import { fakeSent, resetFakeProvider } from '@/lib/groups-provider-fake';
import { listAutoReplies, runLinesAutoReplies, setAutoReplies } from '@/lib/groups-auto-replies';
import {
  AWAY_COOLDOWN_MS,
  GREETING_GAP_MS,
  awayActiveAt,
  cleanAutoReplyInput,
  defaultAutoReplies,
  defaultHours,
  pickAutoReply,
  withinHours,
  type AutoReplySettings,
} from '@/lib/wa-auto-reply-rules';
import { makeUser } from './helpers';

beforeEach(() => {
  vi.stubEnv('GROUPS_FAKE', '1');
  vi.stubEnv('RATE_LIMIT_DISABLED', 'true');
  resetFakeProvider();
  vi.spyOn(console, 'info').mockImplementation(() => undefined);
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

const fakeState = (id: string) => (globalThis as unknown as { __groupsFake: Map<string, { connectedAt: number | null }> }).__groupsFake.get(id);

async function line(label: string): Promise<{ ws: string; number: NumberRow }> {
  const u = await makeUser(label);
  const n = await createNumber(u.id, u.id, { provider: 'fake' });
  await connectNumber(u.id, n.id);
  const s = fakeState(n.id);
  if (s) s.connectedAt = Date.now() - 5000;
  await getDb().prepare("UPDATE groups_numbers SET status = 'connected' WHERE id = ?").run(n.id);
  return { ws: u.id, number: (await getNumberRowById(n.id))! };
}

let seq = 0;
function inbound(chatId: string, at: Date, over: Record<string, unknown> = {}) {
  const group = chatId.endsWith('@g.us');
  return {
    type: 'message' as const,
    chatId,
    isGroup: group,
    fromMe: false,
    senderPhone: group ? '5491100071999' : chatId.replace(/@.*/, ''),
    senderName: 'Persona Prueba',
    providerMessageId: `ar-${Date.now()}-${seq++}`,
    body: 'hola',
    timestamp: at.toISOString(),
    ...over,
  };
}

const GREETING = 'Hola, gracias por escribir';
const AWAY = 'Ahora no estamos';
const base = (over: Partial<AutoReplySettings> = {}): AutoReplySettings => ({ ...defaultAutoReplies(), ...over });

async function chatOf(ws: string, numberId: string, jid: string) {
  const row = (await getDb().prepare('SELECT id FROM groups_chats WHERE number_id = ? AND provider_chat_id = ?').get(numberId, jid)) as { id: string };
  return (await getChatRow(ws, row.id))!;
}

describe('las reglas', () => {
  it('horario de atención: días, horas, la zona y un turno que cruza la medianoche', () => {
    const hours = defaultHours(); // lunes a viernes, 9 a 18
    // Lunes 15 de diciembre de 2026, 13:00 UTC = 10:00 en Buenos Aires.
    expect(withinHours(hours, 'America/Argentina/Buenos_Aires', new Date('2026-12-14T13:00:00Z'))).toBe(true);
    expect(withinHours(hours, 'America/Argentina/Buenos_Aires', new Date('2026-12-14T22:00:00Z'))).toBe(false);
    // Sábado.
    expect(withinHours(hours, 'UTC', new Date('2026-12-19T12:00:00Z'))).toBe(false);
    const night = hours.map(() => ({ on: false, start: '09:00', end: '18:00' }));
    night[1] = { on: true, start: '22:00', end: '06:00' }; // lunes 22 a martes 6
    expect(withinHours(night, 'UTC', new Date('2026-12-14T23:00:00Z'))).toBe(true);
    expect(withinHours(night, 'UTC', new Date('2026-12-15T05:00:00Z'))).toBe(true);
    expect(withinHours(night, 'UTC', new Date('2026-12-15T07:00:00Z'))).toBe(false);
  });

  it('ausencia: siempre, fuera del horario o entre fechas', () => {
    const sat = new Date('2026-12-19T12:00:00Z');
    expect(awayActiveAt(base({ awayOn: true, awayText: AWAY, awayMode: 'always' }), sat)).toBe(true);
    expect(awayActiveAt(base({ awayOn: true, awayText: AWAY, awayMode: 'outside' }), sat)).toBe(true);
    expect(awayActiveAt(base({ awayOn: true, awayText: AWAY, awayMode: 'outside' }), new Date('2026-12-14T12:00:00Z'))).toBe(false);
    const dates = base({ awayOn: true, awayText: AWAY, awayMode: 'dates', from: '2026-12-20T00:00:00.000Z', until: '2026-12-27T00:00:00.000Z' });
    expect(awayActiveAt(dates, sat)).toBe(false);
    expect(awayActiveAt(dates, new Date('2026-12-22T00:00:00Z'))).toBe(true);
    expect(awayActiveAt(dates, new Date('2026-12-27T00:00:00Z'))).toBe(false);
    expect(awayActiveAt(base({ awayOn: false, awayText: AWAY, awayMode: 'always' }), sat)).toBe(false);
  });

  it('qué se manda: la ausencia gana, cada una con su espera', () => {
    const now = new Date('2026-12-19T12:00:00Z');
    const both = base({ greetingOn: true, greetingText: GREETING, awayOn: true, awayText: AWAY, awayMode: 'always' });
    expect(pickAutoReply(both, { now, quietBefore: true, lastGreeting: null, lastAway: null })).toBe('away');
    expect(pickAutoReply(both, { now, quietBefore: true, lastGreeting: null, lastAway: now.getTime() - 60_000 })).toBe('greeting');
    expect(pickAutoReply(both, { now, quietBefore: false, lastGreeting: null, lastAway: now.getTime() - 60_000 })).toBeNull();
    expect(pickAutoReply(both, { now, quietBefore: false, lastGreeting: null, lastAway: now.getTime() - AWAY_COOLDOWN_MS })).toBe('away');
    const greet = base({ greetingOn: true, greetingText: GREETING });
    expect(pickAutoReply(greet, { now, quietBefore: true, lastGreeting: now.getTime() - 86_400_000, lastAway: null })).toBeNull();
    expect(pickAutoReply(greet, { now, quietBefore: true, lastGreeting: now.getTime() - GREETING_GAP_MS, lastAway: null })).toBe('greeting');
  });

  it('lo que manda la pantalla: texto obligatorio, días, fechas y zona válidas', () => {
    const ok = { greetingOn: true, greetingText: ` ${GREETING} `, awayOn: false, awayText: '', awayMode: 'outside', hours: defaultHours(), timezone: 'America/Sao_Paulo' };
    expect(cleanAutoReplyInput(ok)?.greetingText).toBe(GREETING);
    expect(cleanAutoReplyInput({ ...ok, greetingText: '  ' })).toBeNull();
    expect(cleanAutoReplyInput({ ...ok, timezone: 'Marte/Olympus' })).toBeNull();
    expect(cleanAutoReplyInput({ ...ok, awayMode: 'nunca' })).toBeNull();
    expect(cleanAutoReplyInput({ ...ok, greetingText: 'x'.repeat(1001) })).toBeNull();
    expect(cleanAutoReplyInput({ ...ok, hours: defaultHours().slice(0, 6) })).toBeNull();
    expect(cleanAutoReplyInput({ ...ok, hours: defaultHours().map((d) => ({ ...d, start: '25:00' })) })).toBeNull();
    const off = defaultHours().map((d) => ({ ...d, on: false }));
    expect(cleanAutoReplyInput({ ...ok, awayOn: true, awayText: AWAY, hours: off })).toBeNull();
    expect(cleanAutoReplyInput({ ...ok, awayOn: true, awayText: AWAY, awayMode: 'dates' })).toBeNull();
    expect(cleanAutoReplyInput({ ...ok, awayOn: true, awayText: AWAY, awayMode: 'dates', from: '2026-12-27T00:00:00Z', until: '2026-12-20T00:00:00Z' })).toBeNull();
    expect(cleanAutoReplyInput({ ...ok, awayOn: true, awayText: AWAY, awayMode: 'dates', from: '2026-12-20T00:00:00Z' })?.from).toBe('2026-12-20T00:00:00.000Z');
  });
});

describe('Lines: el cron de cada minuto', () => {
  it('bienvenida a quien escribe por primera vez, una sola vez; el chat sigue esperando al equipo', async () => {
    const { ws, number } = await line('auto-greet');
    const t0 = new Date();
    expect(await setAutoReplies(ws, number.id, ws, { ...base({ greetingOn: true, greetingText: GREETING }) }, new Date(t0.getTime() - 1000))).not.toBeNull();
    const jid = '5491100071001@s.whatsapp.net';
    await ingestEvents(number, [inbound(jid, t0)]);
    const first = await runLinesAutoReplies(new Date(t0.getTime() + 30_000));
    expect(first.sent).toBe(1);
    expect(fakeSent(number.id).filter((s) => s.chatId === jid).map((s) => s.text)).toEqual([GREETING]);

    const chat = await chatOf(ws, number.id, jid);
    expect(chat.awaiting_since).toBeTruthy();
    expect(chat.unread_count).toBe(1);
    expect(chat.last_message_preview).toBe('hola');
    const msgs = await listMessages(ws, chat.id);
    const out = msgs.find((m) => m.direction === 'out')!;
    expect(out.authorKind).toBe('auto');
    expect(out.body).toBe(GREETING);
    const sys = msgs.find((m) => m.direction === 'system')!;
    expect(sys.meta).toMatchObject({ event: 'auto_reply', kind: 'greeting' });

    // Otra corrida, sin nada nuevo: no manda. Un segundo mensaje enseguida tampoco (ya no viene de 14 días callado).
    expect((await runLinesAutoReplies(new Date(t0.getTime() + 40_000))).sent).toBe(0);
    await ingestEvents(number, [inbound(jid, new Date(t0.getTime() + 50_000))]);
    expect((await runLinesAutoReplies(new Date(t0.getTime() + 60_000))).sent).toBe(0);
    expect(fakeSent(number.id).filter((s) => s.chatId === jid)).toHaveLength(1);
  });

  it('ausencia siempre: una vez cada 12 horas por chat, y dos corridas a la vez mandan una', async () => {
    const { ws, number } = await line('auto-away');
    const t0 = new Date();
    await setAutoReplies(ws, number.id, ws, base({ awayOn: true, awayText: AWAY, awayMode: 'always' }), new Date(t0.getTime() - 1000));
    const jid = '5491100071002@s.whatsapp.net';
    await ingestEvents(number, [inbound(jid, t0)]);
    const at = new Date(t0.getTime() + 20_000);
    const [a, b] = await Promise.all([runLinesAutoReplies(at), runLinesAutoReplies(at)]);
    expect(a.sent + b.sent).toBe(1);
    await ingestEvents(number, [inbound(jid, new Date(t0.getTime() + 60_000))]);
    expect((await runLinesAutoReplies(new Date(t0.getTime() + 90_000))).sent).toBe(0);
    expect(fakeSent(number.id).filter((s) => s.chatId === jid).map((s) => s.text)).toEqual([AWAY]);
  });

  it('nunca a grupos, a contactos internos ni si el equipo ya contestó', async () => {
    const { ws, number } = await line('auto-skip');
    const t0 = new Date();
    await setAutoReplies(ws, number.id, ws, base({ awayOn: true, awayText: AWAY, awayMode: 'always' }), new Date(t0.getTime() - 1000));
    const group = '120363000000071003@g.us';
    const internal = '5491100071004@s.whatsapp.net';
    const answered = '5491100071005@s.whatsapp.net';
    const { setInternalContact } = await import('@/lib/internal-contacts');
    await setInternalContact(ws, ws, '5491100071004', true);
    await ingestEvents(number, [inbound(group, t0), inbound(internal, t0), inbound(answered, t0)]);
    const chat = await chatOf(ws, number.id, answered);
    await sendMessage(ws, ws, chat.id, { body: 'Ya te respondo' });
    const res = await runLinesAutoReplies(new Date(t0.getTime() + 20_000));
    expect(res.sent).toBe(0);
    expect(fakeSent(number.id).filter((s) => s.text === AWAY)).toHaveLength(0);
  });

  it('apagado no manda nada, y lo que llegó antes de prenderlo tampoco', async () => {
    const { ws, number } = await line('auto-off');
    const t0 = new Date();
    const jid = '5491100071006@s.whatsapp.net';
    await ingestEvents(number, [inbound(jid, t0)]);
    await setAutoReplies(ws, number.id, ws, base({ awayOn: true, awayText: AWAY, awayMode: 'always' }), new Date(t0.getTime() + 1000));
    expect((await runLinesAutoReplies(new Date(t0.getTime() + 20_000))).sent).toBe(0);
    await setAutoReplies(ws, number.id, ws, base({ awayOn: false, awayText: AWAY, awayMode: 'always' }), new Date(t0.getTime() + 2000));
    await ingestEvents(number, [inbound(jid, new Date(t0.getTime() + 3000))]);
    expect((await runLinesAutoReplies(new Date(t0.getTime() + 30_000))).sent).toBe(0);
    const [saved] = await listAutoReplies(ws, [number.id]);
    expect(saved.active).toBe(false);
    expect(saved.settings.awayText).toBe(AWAY);
  });

  it('si el envío falla, la reserva se devuelve y no queda un mensaje', async () => {
    const { ws, number } = await line('auto-fail');
    const t0 = new Date();
    await setAutoReplies(ws, number.id, ws, base({ greetingOn: true, greetingText: GREETING }), new Date(t0.getTime() - 1000));
    const jid = '5491100071007@s.whatsapp.net';
    await ingestEvents(number, [inbound(jid, t0)]);
    const res = await runLinesAutoReplies(new Date(t0.getTime() + 20_000), Date.now() + 10_000, async () => {
      throw new Error('down');
    });
    expect(res.failed).toBe(1);
    const chat = await chatOf(ws, number.id, jid);
    const sent = await getDb().prepare('SELECT 1 FROM groups_auto_reply_sent WHERE chat_id = ?').get(chat.id);
    expect(sent).toBeUndefined();
    expect((await listMessages(ws, chat.id)).some((m) => m.direction === 'out')).toBe(false);
  });

  it('los ajustes son de cada workspace', async () => {
    const a = await line('auto-ws-a');
    const b = await line('auto-ws-b');
    await setAutoReplies(a.ws, a.number.id, a.ws, base({ greetingOn: true, greetingText: GREETING }));
    // Otro workspace no pisa la línea ajena aunque mande su id.
    await setAutoReplies(b.ws, a.number.id, b.ws, base({ greetingOn: true, greetingText: 'otro' }));
    const [mine] = await listAutoReplies(a.ws, [a.number.id]);
    expect(mine.settings.greetingText).toBe(GREETING);
    const [theirs] = await listAutoReplies(b.ws, [a.number.id]);
    expect(theirs.active).toBe(false);
  });
});
