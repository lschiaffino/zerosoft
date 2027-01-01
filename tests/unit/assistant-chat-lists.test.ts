import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SessionUser } from '@/lib/session';
import { addMessage as addInboxMessage, applyThreadAction, createAccount, createFolder, upsertThread } from '@/lib/inbox/core';
import { resetFakeProvider } from '@/lib/groups-provider-fake';
import { connectNumber, createNumber, getNumberRowById, ingestEvents, listChats } from '@/lib/groups';
import { setAssistantModelOverride } from '@/lib/assistant/config';
import { runAssistantTurn, type AssistantEvent } from '@/lib/assistant/engine';
import { fakeAssistantStep } from '@/lib/assistant/fake';
import { fakeModel } from '@/lib/crm-ai-fake';
import { inboxChats, linesChats } from '@/lib/assistant/tools-chat-lists';
import { toolCtx } from '@/lib/assistant/registry';
import { createConversation, addMessage } from '@/lib/assistant/store';
import { makeUser } from './helpers';

/**
 * El asistente cuenta y lista chats por estado con las mismas listas que la
 * app: "sin archivar" es la bandeja, no el total menos las carpetas; nunca
 * cuenta ni lista chats de otra persona.
 */

beforeEach(() => {
  vi.stubEnv('GROUPS_FAKE', '1');
  vi.stubEnv('INBOX_FAKE', '1');
  vi.stubEnv('RATE_LIMIT_DISABLED', 'true');
  resetFakeProvider();
});
afterEach(() => {
  setAssistantModelOverride(null);
  vi.unstubAllEnvs();
});

const owner = (u: { id: string }) => ({ ...u, role: 'owner', apps: '*' }) as unknown as SessionUser;
// Centinela fuera del hexadecimal: no aparece por casualidad en un id.
const SENTINEL = 'zorzal-8812';

/** Estos casos no piden carpetas que no existen: la respuesta no es la de error, y así se lee con su tipo. */
function ok<T extends object>(r: T): Exclude<T, { error: string }> {
  expect(r).not.toHaveProperty('error');
  return r as Exclude<T, { error: string }>;
}

async function inboxWorld(label: string, chats: number) {
  const u = await makeUser(label);
  const acc = await createAccount(u.id, { kind: 'whatsapp', provider: 'fake', label: 'WhatsApp' });
  const ids: string[] = [];
  for (let i = 0; i < chats; i++) {
    const phone = `54911555${String(10000 + i)}`;
    const t = await upsertThread(acc, { externalId: `${phone}@s.whatsapp.net`, kind: 'dm', title: `Contacto ${i}`, handle: phone });
    await addInboxMessage(t, { externalId: `${label}-${i}`, fromMe: false, senderName: `Contacto ${i}`, body: `texto ${SENTINEL}`, sentAt: new Date(Date.now() - (i + 1) * 60_000).toISOString() });
    ids.push(t.id);
  }
  return { u, ids };
}

describe('inbox_chats', () => {
  it('cuenta la bandeja (sin archivar), los archivados y una carpeta como la app, sin texto de mensajes', async () => {
    const w = await inboxWorld('count-inbox', 6);
    await applyThreadAction(w.u.id, w.ids.slice(0, 2), { action: 'archive' });
    const folder = await createFolder(w.u.id, { name: 'Clientes' });
    await applyThreadAction(w.u.id, [w.ids[2], w.ids[3]], { action: 'addFolder', folderId: folder.id });
    const ctx = toolCtx(owner(w.u), 'es');

    const all = ok(await inboxChats(ctx, { state: 'inbox', limit: 2 }));
    expect(all.counts?.inbox).toBe(4);
    expect(all.counts?.archived).toBe(2);
    expect(all.chats).toHaveLength(2);
    expect(all.next).toBeTruthy();
    const more = ok(await inboxChats(ctx, { state: 'inbox', limit: 2, cursor: all.next ?? undefined }));
    expect(more.chats?.map((c: { id: string }) => c.id)).not.toEqual(all.chats?.map((c: { id: string }) => c.id));

    const archived = ok(await inboxChats(ctx, { state: 'archived', limit: 10 }));
    expect(archived.chats?.map((c: { id: string }) => c.id).sort()).toEqual(w.ids.slice(0, 2).sort());

    const inFolder = ok(await inboxChats(ctx, { folder: 'clientes', limit: 10 }));
    expect(inFolder.counts?.folder).toBe(2);
    const noFolder = ok(await inboxChats(ctx, { state: 'nofolder', limit: 0 }));
    expect(noFolder.counts?.nofolder).toBe(2);
    expect(noFolder.chats).toBeUndefined();

    expect(JSON.stringify([all, archived, inFolder])).not.toContain(SENTINEL);
  });

  it('nunca cuenta ni lista la Inbox de otra persona del mismo workspace', async () => {
    const a = await inboxWorld('count-a', 3);
    const b = await inboxWorld('count-b', 5);
    const { createTeam, addMember } = await import('@/lib/teams');
    const team = (await createTeam(a.u.id, 'WS')).id;
    await addMember(team, b.u.id, 'member');
    // b dentro del workspace de a: ve su propia Inbox, no la de a.
    const asB = { ...a.u, actingUser: b.u, role: 'member', apps: '*' } as unknown as SessionUser;
    const r = ok(await inboxChats(toolCtx(asB, 'es'), { limit: 50 }));
    expect(r.counts?.inbox).toBe(5);
    expect(r.chats?.every((c: { id: string }) => b.ids.includes(c.id))).toBe(true);
    const mine = ok(await inboxChats(toolCtx(owner(a.u), 'es'), { limit: 50 }));
    expect(mine.counts?.inbox).toBe(3);
    expect(mine.chats?.some((c: { id: string }) => b.ids.includes(c.id))).toBe(false);
  });

  it('"¿cuántos whatsapps sin archivar?" usa inbox_chats y contesta con la bandeja', async () => {
    const w = await inboxWorld('count-turn', 3);
    await applyThreadAction(w.u.id, [w.ids[0]], { action: 'archive' });
    setAssistantModelOverride(fakeModel(fakeAssistantStep));
    const user = owner(w.u);
    const conversationId = (await createConversation({ workspaceId: user.id, personId: user.id }, 'count')).id;
    const message = '¿cuántos whatsapps hay sin archivar?';
    await addMessage(conversationId, 'user', message);
    const events: AssistantEvent[] = [];
    for await (const e of runAssistantTurn({ user, conversationId, message, page: null, locale: 'es' })) events.push(e);
    const result = events.find((e): e is Extract<AssistantEvent, { type: 'tool-result' }> => e.type === 'tool-result' && e.tool === 'inbox_chats');
    expect((result?.output as { counts: { inbox: number } }).counts.inbox).toBe(2);
    expect(events.flatMap((e) => (e.type === 'text' ? [e.delta] : [])).join('')).toContain('2');
  });
});

describe('lines_chats', () => {
  it('cuenta abiertos y archivados de las líneas que la persona ve; una línea restringida no cuenta', async () => {
    const ws = await makeUser('count-lines');
    const n = await createNumber(ws.id, ws.id, { provider: 'fake', name: 'Ventas' });
    await connectNumber(ws.id, n.id);
    const line = (await getNumberRowById(n.id))!;
    for (let i = 0; i < 3; i++) {
      await ingestEvents(line, [
        { type: 'message', chatId: `54911000004${i}0@c.us`, isGroup: false, fromMe: false, senderPhone: `54911000004${i}0`, senderName: `Cliente ${i}`, providerMessageId: `cl-${i}`, body: `hola ${SENTINEL}` },
      ]);
    }
    const ctx = toolCtx(owner(ws), 'es');
    const before = ok(await linesChats(ctx, { limit: 2 }));
    expect(before.counts?.open).toBe(3);
    expect(before.chats).toHaveLength(2);
    expect(before.next).toBe('2');
    const rest = ok(await linesChats(ctx, { limit: 2, cursor: '2' }));
    expect(rest.chats).toHaveLength(1);
    expect(rest.next).toBeNull();
    expect(JSON.stringify(before)).not.toContain(SENTINEL);

    const { getDb } = await import('@/lib/db');
    const first = (await listChats(ws.id, ws.id)).rows[0];
    await getDb().prepare('UPDATE groups_chats SET archived_at = ? WHERE id = ?').run(new Date().toISOString(), first.id);
    const after = ok(await linesChats(ctx, { state: 'archived', limit: 10 }));
    expect(after.counts?.open).toBe(2);
    expect(after.counts?.archived).toBe(1);
    expect(after.chats?.map((c: { id: string }) => c.id)).toEqual([first.id]);

    const { createTeam, addMember } = await import('@/lib/teams');
    const team = (await createTeam(ws.id, 'WS')).id;
    const outsider = await makeUser('count-lines-out');
    await addMember(team, outsider.id, 'member');
    const { setLineAccess } = await import('@/lib/groups-lines');
    await setLineAccess(ws.id, line.id, { visibility: 'restricted', personIds: [] });
    const as = { ...ws, actingUser: outsider, role: 'member', apps: '*' } as unknown as SessionUser;
    const hidden = ok(await linesChats(toolCtx(as, 'es'), { limit: 10 }));
    expect(hidden.counts?.open).toBe(0);
    expect(hidden.counts?.archived).toBe(0);
    expect(hidden.chats).toEqual([]);
  });
});
