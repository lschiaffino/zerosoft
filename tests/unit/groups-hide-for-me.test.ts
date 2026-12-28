import { beforeEach, describe, expect, it, vi } from 'vitest';
import { connectNumber, createNumber, getNumberRowById, ingestEvents, listChats, listMessages } from '@/lib/groups';
import { hideMessageForMember, unhideMessageForMember } from '@/lib/groups-inbox';
import { searchChatMessages } from '@/lib/groups-chat-search';
import { resetFakeProvider } from '@/lib/groups-provider-fake';
import { makeUser } from './helpers';

/**
 * Lines, "Borrar para mí" (como WhatsApp e Inbox): el mensaje deja de verse solo para quien lo pidió, en el hilo y en
 * la búsqueda del chat. El resto del equipo y los otros workspaces no cambian. Nombres, números y textos inventados.
 */

beforeEach(() => {
  vi.stubEnv('GROUPS_FAKE', '1');
  resetFakeProvider();
});

async function setup(label: string) {
  const user = await makeUser(label);
  const n = await createNumber(user.id, user.id, { provider: 'fake' });
  await connectNumber(user.id, n.id);
  const row = (await getNumberRowById(n.id))!;
  const gid = `1203630${Math.floor(1e9 + Math.random() * 8e9)}@g.us`;
  const ev = (id: string, body: string) => ({
    type: 'message' as const,
    chatId: gid,
    isGroup: true,
    chatName: 'Grupo de prueba',
    fromMe: false,
    senderPhone: '15550001002',
    senderName: 'Beto Prueba',
    providerMessageId: `${id}-${n.id}`,
    body,
  });
  await ingestEvents(row, [ev('h1', 'primero naranja'), ev('h2', 'segundo naranja')]);
  const chat = (await listChats(user.id, user.id)).rows.find((c) => c.kind === 'group')!;
  const messages = await listMessages(user.id, chat.id);
  return { user, chat, messages };
}

describe('Lines: borrar para mí', () => {
  it('saca el mensaje del hilo y de la búsqueda solo para esa persona', async () => {
    const { user, chat, messages } = await setup('hide-me');
    const target = messages.find((m) => m.body === 'primero naranja')!;
    const teammate = 'teammate-of-' + user.id;
    await hideMessageForMember(user.id, user.id, target.id);
    // Dos veces no falla (el menú se puede tocar de nuevo antes de que vuelva la respuesta).
    await hideMessageForMember(user.id, user.id, target.id);

    const mine = await listMessages(user.id, chat.id, { hiddenFor: user.id });
    expect(mine.map((m) => m.body)).toEqual(['segundo naranja']);
    // Otra persona del equipo lo sigue viendo.
    const theirs = await listMessages(user.id, chat.id, { hiddenFor: teammate });
    expect(theirs.map((m) => m.body)).toEqual(['primero naranja', 'segundo naranja']);

    const viewer = { ws: user.id, me: user.id, role: 'owner', restricted: false, mask: false } as unknown as Parameters<typeof searchChatMessages>[1];
    const hits = await searchChatMessages(user.id, viewer, [chat.id], 'naranja');
    expect(hits.hits.map((h) => h.id)).toEqual([messages.find((m) => m.body === 'segundo naranja')!.id]);
    const other = { ...viewer, me: teammate } as typeof viewer;
    expect((await searchChatMessages(user.id, other, [chat.id], 'naranja')).hits).toHaveLength(2);
  });

  it('Deshacer lo trae de vuelta para esa persona y devuelve el mensaje', async () => {
    const { user, chat, messages } = await setup('unhide-me');
    const target = messages.find((m) => m.body === 'primero naranja')!;
    await hideMessageForMember(user.id, user.id, target.id);
    const back = await unhideMessageForMember(user.id, user.id, target.id);
    expect(back.id).toBe(target.id);
    expect((await listMessages(user.id, chat.id, { hiddenFor: user.id })).map((m) => m.body)).toEqual(['primero naranja', 'segundo naranja']);
    // Dos veces no falla.
    await unhideMessageForMember(user.id, user.id, target.id);
  });

  it('no toca mensajes de otro workspace', async () => {
    const a = await setup('hide-a');
    const b = await setup('hide-b');
    await expect(hideMessageForMember(a.user.id, a.user.id, b.messages[0].id)).rejects.toMatchObject({ status: 404 });
    await expect(unhideMessageForMember(a.user.id, a.user.id, b.messages[0].id)).rejects.toMatchObject({ status: 404 });
    expect(await listMessages(b.user.id, b.chat.id, { hiddenFor: a.user.id })).toHaveLength(2);
  });
});
