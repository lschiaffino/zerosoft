/**
 * Lines e Inbox: las ediciones anteriores de un mensaje (lib/wa-edit-history.ts). Cada edición, de WhatsApp o desde
 * zerosoft, guarda el texto de antes con su hora; la misma edición otra vez no agrega nada; una más vieja que llega
 * tarde no pisa; se guardan hasta EDIT_HISTORY_MAX. Con el proveedor falso; textos y números inventados.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getDb } from '@/lib/db';
import { connectNumber, createNumber, getNumberRowById, ingestEvents, listChats, listMessages, sendMessage } from '@/lib/groups';
import { editMessage } from '@/lib/groups-inbox';
import { maskMessage } from '@/lib/groups-access';
import { fakeSent, resetFakeProvider } from '@/lib/groups-provider-fake';
import { listMessages as listInboxMessages, listThreads, type AccountRow } from '@/lib/inbox/core';
import { connectWhatsapp, ingestWhatsappEvents } from '@/lib/inbox/whatsapp';
import { editOwnMessage, sendWaMessage } from '@/lib/inbox/wa-actions';
import { EDIT_HISTORY_MAX, parseEditHistory } from '@/lib/wa-edit-history';
import { makeUser } from './helpers';

beforeEach(() => {
  vi.stubEnv('GROUPS_FAKE', '1');
  vi.stubEnv('INBOX_FAKE', '1');
  resetFakeProvider();
});
afterEach(() => {
  vi.unstubAllEnvs();
});

const fakeState = (id: string) => (globalThis as unknown as { __groupsFake: Map<string, { connectedAt: number | null }> }).__groupsFake.get(id);

async function lines(label: string) {
  const user = await makeUser(label);
  const n = await createNumber(user.id, user.id, { provider: 'fake' });
  await connectNumber(user.id, n.id);
  const s = fakeState(n.id);
  if (s) s.connectedAt = Date.now() - 5000;
  return { ws: user.id, number: (await getNumberRowById(n.id))! };
}

async function inbox(label: string): Promise<{ owner: string; account: AccountRow }> {
  const u = await makeUser(label);
  const { account } = await connectWhatsapp(u.id);
  await getDb().prepare("UPDATE inbox_accounts SET status = 'connected' WHERE id = ?").run(account.id);
  const s = fakeState(`inbox-${account.id}`);
  if (s) s.connectedAt = Date.now() - 5000;
  return { owner: u.id, account: { ...account, status: 'connected' } };
}

const msg = (chatId: string, id: string, body: string, at: string) => ({
  type: 'message' as const,
  chatId,
  isGroup: false,
  fromMe: false,
  senderPhone: chatId.replace(/@.*/, ''),
  senderName: 'Vera Prueba',
  providerMessageId: id,
  body,
  timestamp: at,
});
const edit = (chatId: string, id: string, body: string, at: string) => ({ type: 'edit' as const, chatId, providerMessageId: id, body, at });

const T0 = '2026-12-01T10:00:00.000Z';
const T1 = '2026-12-01T10:02:00.000Z';
const T2 = '2026-12-01T10:05:00.000Z';

describe('parseEditHistory', () => {
  it('tolera JSON roto, entradas sin texto y listas más largas que el tope', () => {
    expect(parseEditHistory(null)).toEqual([]);
    expect(parseEditHistory('no es json')).toEqual([]);
    expect(parseEditHistory('{"a":1}')).toEqual([]);
    expect(parseEditHistory('[{"body":"uno","at":"x"},{"body":""},null]')).toEqual([{ body: 'uno', at: 'x' }]);
    const many = JSON.stringify(Array.from({ length: 30 }, (_, i) => ({ body: `v${i}`, at: '' })));
    expect(parseEditHistory(many)).toHaveLength(EDIT_HISTORY_MAX);
  });
});

describe('Lines: ediciones anteriores', () => {
  it('dos ediciones de WhatsApp guardan las dos versiones de antes; repetidas o tardías no cambian nada', async () => {
    const { ws, number } = await lines('edits-lines');
    const dm = '5491100097101@s.whatsapp.net';
    await ingestEvents(number, [msg(dm, 'eh-1', 'primera', T0)]);
    await ingestEvents(number, [edit(dm, 'eh-1', 'segunda', T1)]);
    await ingestEvents(number, [edit(dm, 'eh-1', 'tercera', T2)]);
    // La misma edición otra vez (un reintento) y una más vieja que llega tarde: ignoradas.
    const again = await ingestEvents(number, [edit(dm, 'eh-1', 'tercera', T2), edit(dm, 'eh-1', 'segunda', T1)]);
    expect(again.ignored).toBe(2);
    const chat = (await listChats(ws, ws, {})).rows.find((c) => c.phone === '5491100097101')!;
    const [m] = await listMessages(ws, chat.id, { limit: 5 });
    expect(m.body).toBe('tercera');
    expect(m.editedAt).toBe(T2);
    expect(m.editHistory).toEqual([
      { body: 'primera', at: T0 },
      { body: 'segunda', at: T1 },
    ]);
  });

  it('una edición desde zerosoft también guarda la versión de antes (y el eco de WhatsApp no la duplica)', async () => {
    const { ws, number } = await lines('edits-lines-local');
    const dm = '5491100097102@s.whatsapp.net';
    await ingestEvents(number, [msg(dm, 'eh-2', 'hola', new Date().toISOString())]);
    const chat = (await listChats(ws, ws, {})).rows.find((c) => c.phone === '5491100097102')!;
    const sent = await sendMessage(ws, ws, chat.id, { body: 'Te mando el presupuesto' });
    const viewer = { me: ws, isAdmin: true };
    const edited = await editMessage(ws, viewer, sent.id, 'Te mando el presupuesto final');
    expect(fakeSent(number.id).map((s) => s.kind)).toContain('edit');
    expect(edited.editHistory).toEqual([{ body: 'Te mando el presupuesto', at: sent.createdAt }]);
    // Editar con el mismo texto no agrega una versión.
    const same = await editMessage(ws, viewer, sent.id, 'Te mando el presupuesto final');
    expect(same.editHistory).toHaveLength(1);
  });

  it('se guardan hasta EDIT_HISTORY_MAX versiones: las más viejas se caen', async () => {
    const { ws, number } = await lines('edits-lines-cap');
    const dm = '5491100097103@s.whatsapp.net';
    await ingestEvents(number, [msg(dm, 'eh-3', 'v0', T0)]);
    const total = EDIT_HISTORY_MAX + 5;
    for (let i = 1; i <= total; i++) await ingestEvents(number, [edit(dm, 'eh-3', `v${i}`, new Date(Date.parse(T0) + i * 60_000).toISOString())]);
    const chat = (await listChats(ws, ws, {})).rows.find((c) => c.phone === '5491100097103')!;
    const [m] = await listMessages(ws, chat.id, { limit: 5 });
    expect(m.body).toBe(`v${total}`);
    expect(m.editHistory).toHaveLength(EDIT_HISTORY_MAX);
    expect(m.editHistory![0].body).toBe(`v${total - EDIT_HISTORY_MAX}`);
    expect(m.editHistory!.at(-1)!.body).toBe(`v${total - 1}`);
  });

  it('un mensaje editado antes de guardar versiones no tiene lista; quien ve teléfonos ocultos los ve ocultos en una nota', async () => {
    const { ws, number } = await lines('edits-lines-old');
    const dm = '5491100097104@s.whatsapp.net';
    await ingestEvents(number, [msg(dm, 'eh-4', 'antes', T0)]);
    await getDb().prepare("UPDATE groups_messages SET body = 'después', edited_at = ? WHERE provider_message_id = 'eh-4'").run(T1);
    const chat = (await listChats(ws, ws, {})).rows.find((c) => c.phone === '5491100097104')!;
    const [m] = await listMessages(ws, chat.id, { limit: 5 });
    expect(m.editedAt).toBe(T1);
    expect(m.editHistory).toBeUndefined();
    const note = { ...m, direction: 'note' as const, editHistory: [{ body: 'llamar al 5491100097199', at: T0 }] };
    const masked = maskMessage({ mask: true } as Parameters<typeof maskMessage>[0], note);
    expect(masked.editHistory![0].body).not.toContain('5491100097199');
  });
});

describe('Inbox: ediciones anteriores', () => {
  it('dos ediciones de WhatsApp guardan las dos versiones; repetidas o tardías no cambian nada', async () => {
    const { owner, account } = await inbox('edits-inbox');
    const dm = '5491100097201@s.whatsapp.net';
    await ingestWhatsappEvents(account, [msg(dm, 'ie-1', 'primera', T0)]);
    await ingestWhatsappEvents(account, [edit(dm, 'ie-1', 'segunda', T1)]);
    await ingestWhatsappEvents(account, [edit(dm, 'ie-1', 'tercera', T2)]);
    await ingestWhatsappEvents(account, [edit(dm, 'ie-1', 'tercera', T2), edit(dm, 'ie-1', 'segunda', T1)]);
    const th = (await listThreads(owner, { view: 'whatsapp' })).find((t) => t.handle === '5491100097201')!;
    const m = (await listInboxMessages(owner, th.id)).messages.find((x) => x.body === 'tercera')!;
    expect(m).toMatchObject({ edited: true, editedAt: T2 });
    expect(m.editHistory).toEqual([
      { body: 'primera', at: T0 },
      { body: 'segunda', at: T1 },
    ]);
  });

  it('una edición desde zerosoft guarda la versión de antes; el eco de WhatsApp no la duplica', async () => {
    const { owner, account } = await inbox('edits-inbox-local');
    const dm = '5491100097202@s.whatsapp.net';
    await ingestWhatsappEvents(account, [msg(dm, 'ie-2', 'hola', new Date().toISOString())]);
    const th = (await listThreads(owner, { view: 'whatsapp' })).find((t) => t.handle === '5491100097202')!;
    await sendWaMessage(owner, th.id, 'Nos vemos a las 9');
    const mine = (await listInboxMessages(owner, th.id)).messages.find((x) => x.fromMe)!;
    await editOwnMessage(owner, mine.id, 'Nos vemos a las 10');
    const row = (await getDb().prepare('SELECT external_id FROM inbox_messages WHERE id = ?').get(mine.id)) as { external_id: string };
    await ingestWhatsappEvents(account, [{ ...edit(dm, row.external_id, 'Nos vemos a las 10', new Date().toISOString()) }]);
    const m = (await listInboxMessages(owner, th.id)).messages.find((x) => x.id === mine.id)!;
    expect(m.body).toBe('Nos vemos a las 10');
    expect(m.editHistory).toEqual([{ body: 'Nos vemos a las 9', at: mine.sentAt }]);
  });

  it('se guardan hasta EDIT_HISTORY_MAX versiones', async () => {
    const { owner, account } = await inbox('edits-inbox-cap');
    const dm = '5491100097203@s.whatsapp.net';
    await ingestWhatsappEvents(account, [msg(dm, 'ie-3', 'v0', T0)]);
    const total = EDIT_HISTORY_MAX + 3;
    for (let i = 1; i <= total; i++) await ingestWhatsappEvents(account, [edit(dm, 'ie-3', `v${i}`, new Date(Date.parse(T0) + i * 60_000).toISOString())]);
    const th = (await listThreads(owner, { view: 'whatsapp' })).find((t) => t.handle === '5491100097203')!;
    const m = (await listInboxMessages(owner, th.id)).messages.find((x) => x.body === `v${total}`)!;
    expect(m.editHistory).toHaveLength(EDIT_HISTORY_MAX);
    expect(m.editHistory![0].body).toBe(`v${total - EDIT_HISTORY_MAX}`);
  });
});
