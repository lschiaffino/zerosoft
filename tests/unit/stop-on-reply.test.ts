import { mkdtempSync } from 'fs';
import os from 'os';
import path from 'path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getDb } from '@/lib/db';
import { connectNumber, createNumber, getNumberRowById, ingestEvents, listChats } from '@/lib/groups';
import { createBroadcast, listScheduledMessages, processBroadcasts, skipReplied, updateBroadcast } from '@/lib/groups-broadcasts';
import { fakeSent, resetFakeProvider } from '@/lib/groups-provider-fake';
import { listScheduled, upsertThread } from '@/lib/inbox/core';
import { createBatch, replaceBatch, stopReplied } from '@/lib/inbox/schedule';
import { sendDueScheduled, sendScheduledNow } from '@/lib/inbox/send';
import { connectWhatsapp } from '@/lib/inbox/whatsapp';
import { makeUser } from './helpers';

beforeEach(() => {
  vi.stubEnv('GROUPS_FAKE', '1');
  vi.stubEnv('INBOX_FAKE', '1');
  vi.stubEnv('RATE_LIMIT_DISABLED', 'true');
  vi.stubEnv('BLOB_READ_WRITE_TOKEN', '');
  vi.stubEnv('UPLOADS_DIR', mkdtempSync(path.join(os.tmpdir(), 'stop-reply-')));
  resetFakeProvider();
});
afterEach(() => vi.unstubAllEnvs());

const tick = () => new Promise((r) => setTimeout(r, 5));
const at = (base: Date, s: number) => new Date(base.getTime() + s * 1000);

/* ---------------- Inbox ---------------- */

async function inboxChat() {
  const owner = (await makeUser('stop-reply-inbox')).id;
  const { account } = await connectWhatsapp(owner);
  await getDb().prepare("UPDATE inbox_accounts SET status = 'connected' WHERE id = ?").run(account.id);
  // El proveedor falso tarda 1,5 s en "escanear".
  await new Promise((r) => setTimeout(r, 1600));
  const t = await upsertThread(account, { externalId: `54911${Math.floor(1e7 + Math.random() * 8e7)}@s.whatsapp.net`, kind: 'dm', title: 'Caro' });
  const sent = () => fakeSent(`inbox-${account.id}`).filter((m) => m.chatId === t.external_id);
  /** La otra persona escribe a esta hora (lo que deja el mensaje entrante en el hilo). */
  const reply = (when: Date) => getDb().prepare('UPDATE inbox_threads SET last_inbound_at = ? WHERE id = ?').run(when.toISOString(), t.id);
  return { owner, thread: t, sent, reply };
}

describe('Inbox: cancelar si responde', () => {
  it('si responde antes, no sale nada de la secuencia y deja de verse; sin la opción sale igual', async () => {
    const { owner, thread, sent, reply } = await inboxChat();
    const now = new Date();
    const parts = [{ body: 'Te escribo de nuevo por el presupuesto' }, { body: '¿Lo pudiste ver?', delaySec: 1 }];
    const [first] = await createBatch(owner, { threadId: thread.id, sendAt: at(now, 120).toISOString(), parts, key: 'k-stop-1234567', stopOnReply: true }, now);
    expect(first.stopOnReply).toBe(true);
    // Lo que escribió antes de programarlo no cuenta.
    await reply(at(now, -60));
    expect(await stopReplied(at(now, 10))).toBe(0);
    expect(await listScheduled(owner, thread.id)).toHaveLength(2);
    // Responde después: el barrido del cron lo cancela antes de la hora.
    await reply(at(now, 30));
    await sendDueScheduled(at(now, 60));
    expect(await listScheduled(owner, thread.id)).toEqual([]);
    const rows = (await getDb().prepare('SELECT status, error FROM inbox_scheduled WHERE thread_id = ?').all(thread.id)) as Array<{ status: string; error: string }>;
    expect(rows.map((r) => [r.status, r.error])).toEqual([
      ['cancelled', 'replied'],
      ['cancelled', 'replied'],
    ]);
    await sendDueScheduled(at(now, 200), Date.now() + 20_000);
    expect(sent()).toEqual([]);

    // Sin la opción, aunque responda, sale.
    const later = at(now, 300);
    await createBatch(owner, { threadId: thread.id, sendAt: at(later, 60).toISOString(), parts: [{ body: 'Sale igual' }], key: 'k-stop-off-123' }, later);
    await reply(at(later, 30));
    await sendDueScheduled(at(later, 61), Date.now() + 20_000);
    expect(sent().map((m) => m.text)).toEqual(['Sale igual']);
  });

  it('a mitad de una secuencia: lo que ya salió queda y lo que falta se corta', async () => {
    const { owner, thread, sent, reply } = await inboxChat();
    const now = new Date();
    await createBatch(owner, { threadId: thread.id, sendAt: at(now, 60).toISOString(), parts: [{ body: 'uno' }, { body: 'dos', delaySec: 3600 }], key: 'k-stop-mid-1234', stopOnReply: true }, now);
    await sendDueScheduled(at(now, 61));
    expect(sent().map((m) => m.text)).toEqual(['uno']);
    await reply(at(now, 120));
    await sendDueScheduled(at(now, 4000), Date.now() + 20_000);
    expect(sent().map((m) => m.text)).toEqual(['uno']);
    expect(await listScheduled(owner, thread.id)).toEqual([]);
  });

  it('editar sin la opción la conserva (y su hora de inicio); "Enviar ya" sale aunque haya respondido', async () => {
    const { owner, thread, sent, reply } = await inboxChat();
    const now = new Date();
    const [s] = await createBatch(owner, { threadId: thread.id, sendAt: at(now, 600).toISOString(), parts: [{ body: 'hola' }], key: 'k-stop-edit-123', stopOnReply: true }, now);
    const since = ((await getDb().prepare('SELECT stop_on_reply_since AS v FROM inbox_scheduled WHERE id = ?').get(s.id)) as { v: string }).v;
    const [edited] = await replaceBatch(owner, s.id, { sendAt: at(now, 900).toISOString(), parts: [{ body: 'hola de nuevo' }] }, at(now, 60));
    expect(edited.stopOnReply).toBe(true);
    expect(((await getDb().prepare('SELECT stop_on_reply_since AS v FROM inbox_scheduled WHERE id = ?').get(edited.id)) as { v: string }).v).toBe(since);
    // Apagarla al editar.
    const [off] = await replaceBatch(owner, edited.id, { sendAt: at(now, 900).toISOString(), parts: [{ body: 'hola de nuevo' }], stopOnReply: false }, at(now, 61));
    expect(off.stopOnReply).toBe(false);
    const [on] = await replaceBatch(owner, off.id, { sendAt: at(now, 900).toISOString(), parts: [{ body: 'hola de nuevo' }], stopOnReply: true }, at(now, 62));
    expect(on.stopOnReply).toBe(true);
    // Respondió; la persona igual pide mandarlo ya.
    await reply(at(now, 120));
    await sendScheduledNow(on.id, at(now, 130));
    expect(sent().map((m) => m.text)).toEqual(['hola de nuevo']);
  });
});

/* ---------------- Lines ---------------- */

async function linesChats(label: string) {
  const user = await makeUser(label);
  const n = await createNumber(user.id, user.id, { provider: 'fake' });
  await connectNumber(user.id, n.id);
  const s = (globalThis as unknown as { __groupsFake: Map<string, { connectedAt: number | null }> }).__groupsFake.get(n.id);
  if (s) s.connectedAt = Date.now() - 5000;
  const row = (await getNumberRowById(n.id))!;
  const inbound = (chatId: string, id: string, body: string) => ({
    type: 'message' as const,
    chatId,
    isGroup: false,
    fromMe: false,
    senderPhone: chatId.split('@')[0],
    senderName: 'Ana',
    providerMessageId: id,
    body,
  });
  await ingestEvents(row, [inbound('5491155552001@c.us', `${label}-A`, 'Hola')]);
  await ingestEvents(row, [inbound('5491155552002@c.us', `${label}-B`, 'Hola')]);
  const chats = (await listChats(user.id, user.id)).rows;
  const a = chats.find((c) => c.phone === '5491155552001')!;
  const b = chats.find((c) => c.phone === '5491155552002')!;
  const replyA = (id: string) => ingestEvents(row, [inbound('5491155552001@c.us', id, 'Ya te respondo')]);
  const sentTo = (chat: string) =>
    getDb()
      .prepare("SELECT COUNT(*) AS n FROM groups_messages WHERE chat_id = ? AND direction = 'out'")
      .get(chat)
      .then((r) => Number((r as { n: number }).n));
  return { user, a, b, replyA, sentTo };
}

describe('Lines: cancelar si responde', () => {
  it('a un chat que escribió después de programarlo no le sale; a los demás sí', async () => {
    const { user, a, b, replyA, sentTo } = await linesChats('stop-reply-lines');
    const bc = await createBroadcast(user.id, user.id, { body: '¿Pudiste verlo?', chatIds: [a.id, b.id], kind: 'scheduled', scheduledAt: new Date(Date.now() + 3600_000).toISOString(), stopOnReply: true });
    expect(bc.stopOnReply).toBe(true);
    await tick();
    await replyA('stop-reply-lines-A2');
    // El barrido lo saca de la tira del chat que respondió antes de la hora.
    expect(await skipReplied()).toBe(1);
    expect(await listScheduledMessages(user.id, user.id, { chatId: a.id })).toEqual([]);
    expect((await listScheduledMessages(user.id, user.id, { chatId: b.id })).map((s) => s.id)).toEqual([bc.id]);
    await processBroadcasts({ now: new Date(Date.now() + 2 * 3600_000), gapMs: 0, broadcastId: bc.id });
    expect(await sentTo(a.id)).toBe(0);
    expect(await sentTo(b.id)).toBe(1);
    const rec = (await getDb().prepare('SELECT chat_id, status, error FROM groups_broadcast_recipients WHERE broadcast_id = ?').all(bc.id)) as Array<{ chat_id: string; status: string; error: string }>;
    expect(rec.find((r) => r.chat_id === a.id)).toMatchObject({ status: 'skipped', error: 'replied' });
  });

  it('se activa después de programarlo, cuenta desde que se programó, y si nadie queda se cancela', async () => {
    const { user, a, replyA, sentTo } = await linesChats('stop-reply-lines-2');
    const bc = await createBroadcast(user.id, user.id, { body: 'Te escribo mañana', chatIds: [a.id], kind: 'scheduled', scheduledAt: new Date(Date.now() + 3600_000).toISOString() });
    expect(bc.stopOnReply).toBe(false);
    await tick();
    await replyA('stop-reply-lines-2-A2');
    // Sin la opción no pasa nada.
    expect(await skipReplied()).toBe(0);
    const on = await updateBroadcast(user.id, bc.id, { stopOnReply: true });
    expect(on.stopOnReply).toBe(true);
    await skipReplied();
    const row = (await getDb().prepare('SELECT status FROM groups_broadcasts WHERE id = ?').get(bc.id)) as { status: string };
    expect(row.status).toBe('cancelled');
    expect(await listScheduledMessages(user.id, user.id, { chatId: a.id })).toEqual([]);
    await processBroadcasts({ now: new Date(Date.now() + 2 * 3600_000), gapMs: 0 });
    expect(await sentTo(a.id)).toBe(0);
  });
});
