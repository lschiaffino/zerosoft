import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SessionUser } from '@/lib/session';
import { addMessage as addInboxMessage, applyThreadAction, createAccount, createFolder, getThreadRow, upsertThread } from '@/lib/inbox/core';
import { resetFakeProvider } from '@/lib/groups-provider-fake';
import { connectNumber, createNumber, getNumberRowById, ingestEvents, listChats } from '@/lib/groups';
import { setAssistantModelOverride } from '@/lib/assistant/config';
import { runAssistantTurn, type AssistantEvent } from '@/lib/assistant/engine';
import { decideAction } from '@/lib/assistant/actions';
import { addMessage, createConversation } from '@/lib/assistant/store';
import { toolCtx } from '@/lib/assistant/registry';
import { _inboxBulkViewsValid, inboxActivity, inboxChatDetails, linesActivity, linesChatDetails } from '@/lib/assistant/tools-chat-more';
import { makeUser } from './helpers';
import { scriptedModel } from './ai-mock';

/**
 * Acciones en tanda (con tarjeta), detalle de un chat y actividad por día, en
 * Inbox y Lines: solo los chats de la persona (Inbox) o los que ve (Lines), sin
 * el texto de los mensajes.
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
const SENTINEL = 'zorzal-5530';
const DAY = 86_400_000;

async function inboxWorld(label: string, ages: number[]) {
  const u = await makeUser(label);
  const acc = await createAccount(u.id, { kind: 'whatsapp', provider: 'fake', label: 'WhatsApp' });
  const ids: string[] = [];
  for (const [i, days] of ages.entries()) {
    const phone = `54911556${String(10000 + i)}`;
    const t = await upsertThread(acc, { externalId: `${phone}@s.whatsapp.net`, kind: 'dm', title: `Contacto ${i}`, handle: phone });
    await addInboxMessage(t, { externalId: `${label}-${i}`, fromMe: false, senderName: `Contacto ${i}`, body: `texto ${SENTINEL}`, sentAt: new Date(Date.now() - days * DAY - 60_000).toISOString() });
    ids.push(t.id);
  }
  return { u, ids };
}

async function turn(user: SessionUser, message: string) {
  const conversationId = (await createConversation({ workspaceId: user.id, personId: user.actingUser?.id ?? user.id }, 'more')).id;
  await addMessage(conversationId, 'user', message);
  const events: AssistantEvent[] = [];
  for await (const e of runAssistantTurn({ user, conversationId, message, page: null, locale: 'es' })) events.push(e);
  const actions = events.filter((e): e is Extract<AssistantEvent, { type: 'action' }> => e.type === 'action').map((e) => e.action);
  return { conversationId, events, actions };
}

describe('propose_inbox_bulk', () => {
  it('archiva solo los chats viejos de la persona, después de confirmar', async () => {
    const w = await inboxWorld('bulk-inbox', [40, 35, 2, 1]);
    const other = await inboxWorld('bulk-inbox-other', [50]);
    const user = owner(w.u);
    setAssistantModelOverride(scriptedModel([{ tool: 'propose_inbox_bulk', input: { do: 'archive', olderThanDays: 30 } }, { text: 'listo para confirmar' }]));
    const r = await turn(user, 'archivá todo lo de hace más de 30 días');
    expect(r.actions).toHaveLength(1);
    const card = r.actions[0] as { id: string; summary: string; details: Array<{ after: string }> };
    expect(card.summary).toContain('2');
    expect(JSON.stringify(card)).not.toContain(SENTINEL);
    // Antes de confirmar no cambia nada.
    expect((await getThreadRow(w.u.id, w.ids[0])).archived_at).toBeFalsy();
    await decideAction({ user, locale: 'es', id: card.id, decision: 'confirm' });
    expect((await getThreadRow(w.u.id, w.ids[0])).archived_at).toBeTruthy();
    expect((await getThreadRow(w.u.id, w.ids[1])).archived_at).toBeTruthy();
    expect((await getThreadRow(w.u.id, w.ids[2])).archived_at).toBeFalsy();
    // Lo de otra persona nunca se toca.
    expect((await getThreadRow(other.u.id, other.ids[0])).archived_at).toBeFalsy();
  });

  it('mueve a una carpeta los chats sin carpeta, y las vistas aceptadas existen', async () => {
    expect(_inboxBulkViewsValid).toBe(true);
    const w = await inboxWorld('bulk-folder', [1, 1, 1]);
    const f = await createFolder(w.u.id, { name: 'Clientes' });
    await applyThreadAction(w.u.id, [w.ids[0]], { action: 'addFolder', folderId: f.id });
    const user = owner(w.u);
    setAssistantModelOverride(scriptedModel([{ tool: 'propose_inbox_bulk', input: { do: 'addFolder', state: 'nofolder', targetFolder: 'clientes' } }, { text: 'ok' }]));
    const r = await turn(user, 'pasá a Clientes los que no tienen carpeta');
    const card = r.actions[0] as { id: string };
    await decideAction({ user, locale: 'es', id: card.id, decision: 'confirm' });
    const { getDb } = await import('@/lib/db');
    const n = (await getDb().prepare('SELECT COUNT(*) AS n FROM inbox_thread_folders WHERE folder_id = ?').get(f.id)) as { n: number };
    expect(Number(n.n)).toBe(3);
  });
});

async function linesWorld(label: string, chats: number) {
  const ws = await makeUser(label);
  const n = await createNumber(ws.id, ws.id, { provider: 'fake', name: 'Ventas' });
  await connectNumber(ws.id, n.id);
  const line = (await getNumberRowById(n.id))!;
  for (let i = 0; i < chats; i++) {
    await ingestEvents(line, [
      { type: 'message', chatId: `54911000005${i}0@c.us`, isGroup: false, fromMe: false, senderPhone: `54911000005${i}0`, senderName: `Cliente ${i}`, providerMessageId: `${label}-${i}`, body: `hola ${SENTINEL}` },
    ]);
  }
  return { ws, line };
}

describe('propose_lines_bulk', () => {
  it('cierra los chats abiertos que la persona ve; quien no ve la línea no toca nada', async () => {
    const w = await linesWorld('bulk-lines', 3);
    const user = owner(w.ws);
    setAssistantModelOverride(scriptedModel([{ tool: 'propose_lines_bulk', input: { do: 'close' } }, { text: 'ok' }]));
    const r = await turn(user, 'cerrá todos los abiertos');
    const card = r.actions[0] as { id: string; summary: string };
    expect(card.summary).toContain('3');
    await decideAction({ user, locale: 'es', id: card.id, decision: 'confirm' });
    expect((await listChats(w.ws.id, w.ws.id, { filter: 'closed' })).total).toBe(3);

    const { createTeam, addMember } = await import('@/lib/teams');
    const team = (await createTeam(w.ws.id, 'WS')).id;
    const outsider = await makeUser('bulk-lines-out');
    await addMember(team, outsider.id, 'member');
    const { setLineAccess } = await import('@/lib/groups-lines');
    await setLineAccess(w.ws.id, w.line.id, { visibility: 'restricted', personIds: [] });
    const as = { ...w.ws, actingUser: outsider, role: 'member', apps: '*' } as unknown as SessionUser;
    setAssistantModelOverride(scriptedModel([{ tool: 'propose_lines_bulk', input: { do: 'reopen', state: 'closed' } }, { text: 'ok' }]));
    const r2 = await turn(as, 'reabrí los cerrados');
    expect(r2.actions).toHaveLength(0);
    expect((await listChats(w.ws.id, w.ws.id, { filter: 'closed' })).total).toBe(3);
  });
});

describe('detalle y actividad', () => {
  it('Inbox: el estado del chat sin texto de mensajes, y nunca uno ajeno', async () => {
    const w = await inboxWorld('detail-inbox', [1]);
    const other = await inboxWorld('detail-inbox-other', [1]);
    const d = await inboxChatDetails(w.u.id, w.ids[0]);
    expect(d).toMatchObject({ state: 'inbox', unread: 1, pinned: false });
    expect(JSON.stringify(d)).not.toContain(SENTINEL);
    expect(await inboxChatDetails(w.u.id, other.ids[0])).toEqual({ error: 'chat_not_found' });
    const act = await inboxActivity(toolCtx(owner(w.u), 'es'), 7);
    expect(act.days.reduce((s, x) => s + x.received, 0)).toBe(1);
  });

  it('Lines: detalle y actividad solo de lo que la persona ve', async () => {
    const w = await linesWorld('detail-lines', 2);
    const chat = (await listChats(w.ws.id, w.ws.id)).rows[0];
    const ctx = toolCtx(owner(w.ws), 'es');
    const d = await linesChatDetails(ctx, chat.id);
    expect(d).toMatchObject({ status: 'open', archived: false, line: 'Ventas' });
    expect(JSON.stringify(d)).not.toContain(SENTINEL);
    const act = await linesActivity(ctx, 7);
    expect(act.days.reduce((s, x) => s + x.received, 0)).toBe(2);

    const { createTeam, addMember } = await import('@/lib/teams');
    const team = (await createTeam(w.ws.id, 'WS')).id;
    const outsider = await makeUser('detail-lines-out');
    await addMember(team, outsider.id, 'member');
    const { setLineAccess } = await import('@/lib/groups-lines');
    await setLineAccess(w.ws.id, w.line.id, { visibility: 'restricted', personIds: [] });
    const as = toolCtx({ ...w.ws, actingUser: outsider, role: 'member', apps: '*' } as unknown as SessionUser, 'es');
    expect(await linesChatDetails(as, chat.id)).toEqual({ error: 'chat_not_found' });
    expect((await linesActivity(as, 7)).days).toEqual([]);
  });
});
