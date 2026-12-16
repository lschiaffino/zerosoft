/**
 * Inbox, respuesta automática de ausencia (lib/inbox/away.ts y lib/inbox/away-rules.ts): con la respuesta prendida en
 * una cuenta de correo, quien escribe recibe una respuesta en su hilo, una vez cada 4 días; nunca las listas, los
 * correos automáticos, las direcciones no-reply ni lo que llegó antes de prenderla. El hilo queda en "Para responder".
 * Datos inventados.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getDb } from '@/lib/db';
import { accountDto, addMessage, createAccount, getAccount, getThreadRow, setAccountState, upsertThread, type AccountRow, type ThreadRow } from '@/lib/inbox/core';
import { runAwayReplies, setAccountAway } from '@/lib/inbox/away';
import { AWAY_REPEAT_MS, awayActive, cleanAwayInput, dayEndIso, dayStartIso, isAutomatedMail, isNoReplyAddress, isoToDay } from '@/lib/inbox/away-rules';
import { parseGmailMessage } from '@/lib/gmail';
import { makeUser } from './helpers';

beforeEach(() => {
  vi.stubEnv('INBOX_FAKE', '1');
});
afterEach(() => vi.unstubAllEnvs());

const uid = () => Math.random().toString(36).slice(2, 8);
const later = (ms: number) => new Date(Date.now() + ms);

async function world(text = 'Estoy afuera hasta el lunes.') {
  const owner = (await makeUser(`away-${uid()}`)).id;
  const mail = await createAccount(owner, { kind: 'gmail', provider: 'fake', address: `me-${uid()}@example.test` });
  await setAccountState(mail.id, { status: 'connected' });
  if (text) await setAccountAway(owner, mail.id, { on: true, text, from: null, until: null });
  /** Un correo que llega (por defecto, un segundo después de prender la respuesta). */
  const incoming = async (from: string, opts: { meta?: string; at?: string; thread?: ThreadRow } = {}) => {
    const t = opts.thread ?? (await upsertThread(mail, { externalId: `t-${uid()}`, kind: 'email', title: from, handle: from }));
    await addMessage(t, { externalId: `m-${uid()}`, fromMe: false, senderName: 'Persona', senderHandle: from, subject: 'Hola', body: '¿Nos vemos el jueves?', sentAt: opts.at ?? new Date(Date.now() + 1000).toISOString(), ...(opts.meta ? { meta: opts.meta } : {}) });
    return t;
  };
  return { owner, mail, incoming };
}

/** Un envío que anota a quién se le contestó. */
function sender() {
  const calls: Array<{ thread: string; text: string }> = [];
  return { calls, send: async (_a: AccountRow, t: ThreadRow, text: string) => void calls.push({ thread: t.id, text }) };
}

describe('reglas', () => {
  it('activa solo prendida, con texto y dentro de las fechas', () => {
    const now = new Date('2026-12-20T12:00:00Z');
    expect(awayActive({ on: true, text: 'x', from: null, until: null }, now)).toBe(true);
    expect(awayActive({ on: false, text: 'x', from: null, until: null }, now)).toBe(false);
    expect(awayActive({ on: true, text: '  ', from: null, until: null }, now)).toBe(false);
    expect(awayActive({ on: true, text: 'x', from: '2026-12-21T00:00:00Z', until: null }, now)).toBe(false);
    expect(awayActive({ on: true, text: 'x', from: null, until: '2026-12-20T12:00:00Z' }, now)).toBe(false);
    expect(awayActive({ on: true, text: 'x', from: '2026-12-19T00:00:00Z', until: '2026-12-21T00:00:00Z' }, now)).toBe(true);
  });

  it('limpia lo que manda el navegador', () => {
    expect(cleanAwayInput({ on: true, text: ' Hola ', from: '', until: null })).toEqual({ on: true, text: 'Hola', from: null, until: null });
    expect(cleanAwayInput({ on: true, text: '' })).toBeNull();
    expect(cleanAwayInput({ on: false, text: '' })).toEqual({ on: false, text: '', from: null, until: null });
    expect(cleanAwayInput({ on: true, text: 'x', from: 'mañana' })).toBeNull();
    expect(cleanAwayInput({ on: true, text: 'x', from: '2026-12-22T00:00:00Z', until: '2026-12-21T00:00:00Z' })).toBeNull();
    expect(cleanAwayInput({ on: 'yes', text: 'x' })).toBeNull();
    expect(cleanAwayInput({ on: true, text: 'x'.repeat(5000) })).toBeNull();
  });

  it('direcciones no-reply y correos automáticos', () => {
    for (const a of ['no-reply@x.test', 'noreply@x.test', 'do-not-reply@x.test', 'mailer-daemon@x.test', 'notifications@github.test', 'bounce+abc@x.test', 'roto']) expect(isNoReplyAddress(a), a).toBe(true);
    for (const a of ['ana@x.test', 'replyto@x.test', 'notion@x.test']) expect(isNoReplyAddress(a), a).toBe(false);
    const h = (o: Record<string, string>) => (n: string) => o[n] ?? null;
    expect(isAutomatedMail(h({ 'auto-submitted': 'auto-replied' }))).toBe(true);
    expect(isAutomatedMail(h({ 'auto-submitted': 'no' }))).toBe(false);
    expect(isAutomatedMail(h({ precedence: 'bulk' }))).toBe(true);
    expect(isAutomatedMail(h({ 'x-autoreply': 'yes' }))).toBe(true);
    expect(isAutomatedMail(h({ 'x-auto-response-suppress': 'OOF, AutoReply' }))).toBe(true);
    expect(isAutomatedMail(h({}))).toBe(false);
  });

  it('Gmail guarda si el correo lo mandó una máquina', () => {
    const msg = (headers: Array<{ name: string; value: string }>) =>
      parseGmailMessage({ id: 'm1', threadId: 't1', payload: { mimeType: 'text/plain', headers, body: { data: '' } } } as unknown as Parameters<typeof parseGmailMessage>[0]);
    expect(msg([{ name: 'Auto-Submitted', value: 'auto-generated' }]).auto).toBe(true);
    expect(msg([{ name: 'From', value: 'ana@x.test' }]).auto).toBeUndefined();
  });

  it('las fechas del formulario van y vuelven', () => {
    const from = dayStartIso('2026-12-20')!;
    const until = dayEndIso('2026-12-24')!;
    expect(isoToDay(from)).toBe('2026-12-20');
    expect(isoToDay(until, true)).toBe('2026-12-24');
    expect(Date.parse(until) - Date.parse(dayStartIso('2026-12-24')!)).toBeGreaterThanOrEqual(23 * 3600_000);
    expect(dayStartIso('20/12/2026')).toBeNull();
  });
});

describe('respuesta automática', () => {
  it('contesta una vez a quien escribe, y de nuevo solo pasados 4 días', async () => {
    const w = await world();
    const t = await w.incoming('ana@example.test');
    const s = sender();
    await runAwayReplies(later(2000), Date.now() + 20_000, s.send);
    expect(s.calls.filter((c) => c.thread === t.id)).toEqual([{ thread: t.id, text: 'Estoy afuera hasta el lunes.' }]);
    // Otra vez el mismo correo: nada.
    await runAwayReplies(later(3000), Date.now() + 20_000, s.send);
    expect(s.calls.filter((c) => c.thread === t.id)).toHaveLength(1);
    // Vuelve a escribir al rato: nada (ya se le contestó).
    await w.incoming('ana@example.test', { thread: t, at: later(60_000).toISOString() });
    await runAwayReplies(later(61_000), Date.now() + 20_000, s.send);
    expect(s.calls.filter((c) => c.thread === t.id)).toHaveLength(1);
    // Escribe 4 días después: otra respuesta.
    const after = AWAY_REPEAT_MS + 120_000;
    await w.incoming('ana@example.test', { thread: t, at: later(after).toISOString() });
    await runAwayReplies(later(after + 1000), Date.now() + 20_000, s.send);
    expect(s.calls.filter((c) => c.thread === t.id)).toHaveLength(2);
  });

  it('no contesta listas, correos automáticos, no-reply, la propia cuenta ni lo que llegó antes de prenderla', async () => {
    const w = await world();
    const list = await w.incoming('news@shop.example.test', { meta: JSON.stringify({ unsub: { url: 'https://shop.example.test/baja' } }) });
    const auto = await w.incoming('ana@example.test', { meta: JSON.stringify({ auto: true }) });
    const noreply = await w.incoming('no-reply@shop.example.test');
    const self = await w.incoming(w.mail.address);
    const old = await w.incoming('luis@example.test', { at: new Date(Date.now() - 3600_000).toISOString() });
    const s = sender();
    await runAwayReplies(later(2000), Date.now() + 20_000, s.send);
    const hit = new Set(s.calls.map((c) => c.thread));
    for (const t of [list, auto, noreply, self, old]) expect(hit.has(t.id), t.handle).toBe(false);
  });

  it('apagada, antes del primer día o pasado el último: no contesta', async () => {
    const off = await world('');
    const a = await off.incoming('ana@example.test');
    const future = await world();
    await setAccountAway(future.owner, future.mail.id, { on: true, text: 'Afuera', from: new Date(Date.now() + 86_400_000).toISOString(), until: null });
    const b = await future.incoming('ana@example.test');
    const s = sender();
    await runAwayReplies(later(2000), Date.now() + 20_000, s.send);
    expect(s.calls.map((c) => c.thread)).not.toContain(a.id);
    expect(s.calls.map((c) => c.thread)).not.toContain(b.id);
    const dto = accountDto(await getAccount(future.owner, future.mail.id));
    expect(dto.away).toMatchObject({ on: true, text: 'Afuera', active: false });
  });

  it('con el Gmail de prueba: sale solo a quien escribió, marcada, y el hilo sigue en Para responder', async () => {
    const w = await world('Vuelvo el lunes.');
    // El correo llegó hace un momento (después de prenderla): la respuesta automática es lo más nuevo del hilo.
    await getDb().prepare('UPDATE inbox_accounts SET away_since = ? WHERE id = ?').run(new Date(Date.now() - 60_000).toISOString(), w.mail.id);
    const t = await w.incoming('sofia@example.test', { at: new Date(Date.now() - 30_000).toISOString() });
    const before = await getThreadRow(w.owner, t.id);
    expect(before.last_from_me).toBe(0);
    await runAwayReplies(new Date());
    const rows = (await getDb().prepare('SELECT from_me, body, email_to, meta FROM inbox_messages WHERE thread_id = ? ORDER BY sent_at').all(t.id)) as Array<{ from_me: number; body: string; email_to: string; meta: string | null }>;
    const reply = rows.find((r) => r.from_me === 1);
    expect(reply?.body).toContain('Vuelvo el lunes.');
    expect(reply?.email_to).toBe('sofia@example.test');
    expect(JSON.parse(reply?.meta ?? '{}')).toMatchObject({ away: true });
    const after = await getThreadRow(w.owner, t.id);
    expect(after.last_from_me).toBe(0);
    expect(after.preview).toBe(before.preview);
    expect(after.unread).toBe(before.unread);
    const { fakeGmailSent } = await import('@/lib/inbox/gmail');
    expect(fakeGmailSent().some((m) => m.autoReply && m.to === 'sofia@example.test')).toBe(true);
  });

  it('si el envío falla, la persona queda libre para la próxima', async () => {
    const w = await world();
    const t = await w.incoming('ana@example.test');
    await runAwayReplies(later(2000), Date.now() + 20_000, async () => {
      throw new Error('caído');
    });
    const left = await getDb().prepare('SELECT COUNT(*) AS n FROM inbox_away_replies WHERE account_id = ?').get(w.mail.id);
    expect(Number((left as { n: number }).n)).toBe(0);
    // Llega otro correo suyo: ahora sale.
    await w.incoming('ana@example.test', { thread: t, at: later(5000).toISOString() });
    const s = sender();
    await runAwayReplies(later(6000), Date.now() + 20_000, s.send);
    expect(s.calls.map((c) => c.thread)).toContain(t.id);
  });

  it('guardarla de otra persona es 404; un texto vacío prendido es inválido', async () => {
    const w = await world();
    const other = (await makeUser(`away-o-${uid()}`)).id;
    await expect(setAccountAway(other, w.mail.id, { on: true, text: 'x' })).rejects.toMatchObject({ status: 404 });
    await expect(setAccountAway(w.owner, w.mail.id, { on: true, text: '' })).rejects.toMatchObject({ status: 400 });
  });
});
