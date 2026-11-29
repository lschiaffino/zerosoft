import { beforeEach, describe, expect, it, vi } from 'vitest';
import { resetFakeProvider } from '@/lib/groups-provider-fake';
import { connectNumber, createNumber, getNumberRowById, ingestEvents, listChats, sendMessage } from '@/lib/groups';
import { makeUser } from './helpers';

/**
 * Lines como WhatsApp (y como Inbox): una respuesta tuya, desde la app o desde el teléfono, deja el chat leído. Uno
 * viejo del teléfono que llega tarde no toca lo que llegó después, y lo que falla al salir tampoco.
 */

beforeEach(() => {
  vi.stubEnv('GROUPS_FAKE', '1');
  vi.stubEnv('RATE_LIMIT_DISABLED', 'true');
  resetFakeProvider();
});

async function setup(label: string) {
  const user = await makeUser(label);
  const n = await createNumber(user.id, user.id, { provider: 'fake' });
  await connectNumber(user.id, n.id);
  const s = (globalThis as unknown as { __groupsFake: Map<string, { connectedAt: number | null }> }).__groupsFake.get(n.id);
  if (s) s.connectedAt = Date.now() - 5000;
  return { user, row: (await getNumberRowById(n.id))! };
}

const at = (min: number) => new Date(Date.now() - 60 * 60_000 + min * 60_000).toISOString();

const msg = (chatId: string, id: string, fromMe: boolean, min: number) => ({
  type: 'message' as const,
  chatId,
  isGroup: false,
  fromMe,
  senderPhone: fromMe ? '' : chatId.replace(/@.*/, ''),
  senderName: fromMe ? '' : 'Persona Prueba',
  providerMessageId: id,
  body: fromMe ? 'respuesta' : 'pregunta',
  timestamp: at(min),
});

async function unreadOf(user: string, phone: string): Promise<{ id: string; unread: number }> {
  const chat = (await listChats(user, user)).rows.find((c) => c.phone === phone)!;
  return { id: chat.id, unread: chat.unread };
}

describe('Lines: responder deja el chat leído', () => {
  it('una respuesta desde el teléfono pone el chat en cero', async () => {
    const { user, row } = await setup('lines-read-phone');
    const chat = '5491100000101@c.us';
    await ingestEvents(row, [msg(chat, 'P-1', false, 1), msg(chat, 'P-2', false, 2)]);
    expect((await unreadOf(user.id, '5491100000101')).unread).toBe(2);
    await ingestEvents(row, [msg(chat, 'P-3', true, 3)]);
    expect((await unreadOf(user.id, '5491100000101')).unread).toBe(0);
    // Lo que llega después vuelve a contar desde cero.
    await ingestEvents(row, [msg(chat, 'P-4', false, 4)]);
    expect((await unreadOf(user.id, '5491100000101')).unread).toBe(1);
  });

  it('un mensaje viejo del teléfono que llega tarde no borra lo que llegó después', async () => {
    const { user, row } = await setup('lines-read-late');
    const chat = '5491100000102@c.us';
    await ingestEvents(row, [msg(chat, 'L-1', false, 5), msg(chat, 'L-2', false, 6)]);
    await ingestEvents(row, [msg(chat, 'L-0', true, 1)]);
    expect((await unreadOf(user.id, '5491100000102')).unread).toBe(2);
  });

  it('una respuesta desde la app pone el chat en cero', async () => {
    const { user, row } = await setup('lines-read-app');
    const chat = '5491100000103@c.us';
    await ingestEvents(row, [msg(chat, 'A-1', false, 1), msg(chat, 'A-2', false, 2), msg(chat, 'A-3', false, 3)]);
    const { id, unread } = await unreadOf(user.id, '5491100000103');
    expect(unread).toBe(3);
    await sendMessage(user.id, user.id, id, { body: 'Ya lo vemos' });
    expect((await unreadOf(user.id, '5491100000103')).unread).toBe(0);
  });
});
