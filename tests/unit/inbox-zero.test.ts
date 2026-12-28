import { describe, expect, it } from 'vitest';
import { addMessage, applyThreadAction, createAccount, createFolder, listThreads, upsertThread } from '@/lib/inbox/core';
import { getToZero, zeroCandidates } from '@/lib/inbox/zero';
import { isZeroAge, ZERO_VIEWS, zeroCutoff, zeroPicks } from '@/lib/inbox/zero-rules';
import { zeroSchema } from '@/lib/inbox/schemas';
import { makeUser } from './helpers';

const DAY = 86_400_000;

/** Inbox: llegar a cero (Hecho a los chats de la vista más viejos que el corte, con deshacer). */
describe('Inbox: llegar a cero', () => {
  it('cortes: un día, una semana, treinta días, o todos', () => {
    const now = new Date('2026-12-13T12:00:00.000Z');
    expect(zeroCutoff('day', now)?.toISOString()).toBe('2026-12-12T12:00:00.000Z');
    expect(zeroCutoff('week', now)?.toISOString()).toBe('2026-12-06T12:00:00.000Z');
    expect(zeroCutoff('month', now)?.toISOString()).toBe('2026-11-13T12:00:00.000Z');
    expect(zeroCutoff('all', now)).toBeNull();
    expect(isZeroAge('week')).toBe(true);
    expect(isZeroAge('year')).toBe(false);
  });

  it('entra lo no fijado y más viejo que el corte; sin fecha cuenta como viejo', () => {
    const cut = new Date('2026-12-06T12:00:00.000Z');
    expect(zeroPicks({ pinned: false, lastMessageAt: '2026-12-01T00:00:00.000Z' }, cut)).toBe(true);
    expect(zeroPicks({ pinned: false, lastMessageAt: '2026-12-10T00:00:00.000Z' }, cut)).toBe(false);
    expect(zeroPicks({ pinned: true, lastMessageAt: '2026-12-01T00:00:00.000Z' }, cut)).toBe(false);
    expect(zeroPicks({ pinned: false, lastMessageAt: null }, cut)).toBe(true);
    expect(zeroPicks({ pinned: false, lastMessageAt: '2026-12-10T00:00:00.000Z' }, null)).toBe(true);
    expect(zeroPicks({ pinned: true, lastMessageAt: null }, null)).toBe(false);
  });

  it('solo en las vistas de pendientes; el pedido se valida', () => {
    expect(ZERO_VIEWS.has('inbox')).toBe(true);
    expect(ZERO_VIEWS.has('email')).toBe(true);
    expect(ZERO_VIEWS.has('archived')).toBe(false);
    expect(ZERO_VIEWS.has('done')).toBe(false);
    expect(ZERO_VIEWS.has('snoozed')).toBe(false);
    expect(zeroSchema.safeParse({ zero: 'week', view: 'inbox' }).success).toBe(true);
    expect(zeroSchema.safeParse({ zero: 'year', view: 'inbox' }).success).toBe(false);
    expect(zeroSchema.safeParse({ zero: 'week', view: 'nope' }).success).toBe(false);
  });

  async function setup(tag: string) {
    const owner = (await makeUser(`inbox-zero-${tag}`)).id;
    const acc = await createAccount(owner, { kind: 'whatsapp', provider: 'fake', label: 'WhatsApp' });
    const thread = async (title: string, daysAgo: number) => {
      const t = await upsertThread(acc, { externalId: `${Math.floor(Math.random() * 1e12)}@s.whatsapp.net`, kind: 'dm', title });
      await addMessage(t, { externalId: `m-${t.id}`, fromMe: false, body: 'test', sentAt: new Date(Date.now() - daysAgo * DAY).toISOString() });
      await applyThreadAction(owner, [t.id], { action: 'read' });
      return t;
    };
    return { owner, thread };
  }
  const inboxTitles = async (owner: string) => (await listThreads(owner, { view: 'inbox' })).map((t) => t.title).sort();

  it('marca Hecho lo viejo de la bandeja, deja lo nuevo y lo fijado, y se deshace', async () => {
    const { owner, thread } = await setup('base');
    await thread('Today', 0);
    await thread('Three days', 3);
    await thread('Ten days', 10);
    await thread('Forty days', 40);
    const pinned = await thread('Pinned old', 40);
    await applyThreadAction(owner, [pinned.id], { action: 'pin' });

    expect((await zeroCandidates(owner, 'month', { view: 'inbox' })).ids).toHaveLength(1);
    expect((await zeroCandidates(owner, 'week', { view: 'inbox' })).ids).toHaveLength(2);
    expect((await zeroCandidates(owner, 'all', { view: 'inbox' })).ids).toHaveLength(4);

    const res = await getToZero(owner, 'week', { view: 'inbox' });
    expect(res.ids).toHaveLength(2);
    expect(res.more).toBe(false);
    expect(await inboxTitles(owner)).toEqual(['Pinned old', 'Three days', 'Today']);

    // Deshacer: los mismos ids vuelven.
    await applyThreadAction(owner, res.ids, { action: 'undone' });
    expect(await inboxTitles(owner)).toEqual(['Forty days', 'Pinned old', 'Ten days', 'Three days', 'Today']);
  });

  it('en una carpeta, solo los de la carpeta', async () => {
    const { owner, thread } = await setup('folder');
    const folder = await createFolder(owner, { name: 'Folder A' });
    const inside = await thread('Inside old', 20);
    await thread('Outside old', 20);
    await applyThreadAction(owner, [inside.id], { action: 'addFolder', folderId: folder.id });
    const res = await getToZero(owner, 'week', { view: 'inbox', folderId: folder.id });
    expect(res.ids).toEqual([inside.id]);
    expect(await inboxTitles(owner)).toEqual(['Outside old']);
  });

  it('nunca toca los chats de otra persona', async () => {
    const a = await setup('a');
    const b = await setup('b');
    await a.thread('Mine old', 20);
    await b.thread('Theirs old', 20);
    const res = await getToZero(a.owner, 'all', { view: 'inbox' });
    expect(res.ids).toHaveLength(1);
    expect(await inboxTitles(b.owner)).toEqual(['Theirs old']);
  });
});
