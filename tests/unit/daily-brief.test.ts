/**
 * Resumen del día (lib/daily-brief.ts) en Lines e Inbox, y su email
 * (lib/daily-brief-email.ts). Lo central: nunca trae un chat que la persona no
 * ve (líneas restringidas, acceso por etiqueta, otro workspace, el Inbox de
 * otra persona), ni el texto de un mensaje o de una nota.
 * Números, nombres y textos inventados.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SessionUser } from '@/lib/session';
import { getDb } from '@/lib/db';
import { connectNumber, createNumber, getNumberRowById, ingestEvents, listChats, updateChat } from '@/lib/groups';
import { resetFakeProvider } from '@/lib/groups-provider-fake';
import type { InboundEvent } from '@/lib/groups-provider';
import { groupsViewer, updatePlatformSettings } from '@/lib/groups-access';
import { briefCardOn, briefDismissed, briefEmailOn, briefKey, briefOff, briefName, cleanDay, cleanDayEnd, dismissBrief, inboxBrief, inboxBriefPayload, linesBrief, serverLocalDay, setBriefCard, setBriefEmail, type DailyBrief } from '@/lib/daily-brief';
import { briefEmailDue, buildBriefEmail, dayEndIn, sendDailyBriefEmails } from '@/lib/daily-brief-email';
import { briefUnsubscribeHeaders, briefUnsubscribeToken, parseBriefUnsubscribeToken } from '@/lib/daily-brief-unsub';
import { unsubscribeToken } from '@/lib/lifecycle/prefs';
import { NextRequest } from 'next/server';
import { createNotification } from '@/lib/notifications';
import { addMessage, createAccount, upsertThread } from '@/lib/inbox/core';
import { asMember, asOwner, roles, workspaceWithMember } from './access-helpers';
import { saveWorkspaceAppRule } from '@/lib/workspace-apps';
import { loadInternalSet, setInternalContact } from '@/lib/internal-contacts';
import { createGroupTask } from '@/lib/groups-tasks';

const session = vi.hoisted(() => ({ user: null as SessionUser | null }));
vi.mock('@/lib/session', async (orig) => ({ ...((await orig()) as object), getCurrentUser: async () => session.user }));
const mail = vi.hoisted(() => ({ sent: [] as Array<{ to: string; subject: string; text: string; html?: string; headers?: Record<string, string> }> }));
vi.mock('@/lib/email', async (orig) => ({
  ...((await orig()) as object),
  sendEmail: async (o: { to: string; subject: string; text: string; html?: string; headers?: Record<string, string> }) => {
    mail.sent.push(o);
    return { ok: true };
  },
}));

const A = '5490000000301';
const B = '5490000000302';
const C = '5490000000303';
const SECRET = 'texto privado de la nota';

beforeEach(() => {
  vi.stubEnv('GROUPS_FAKE', '1');
  vi.stubEnv('RATE_LIMIT_DISABLED', 'true');
  resetFakeProvider();
  mail.sent = [];
});
afterEach(() => vi.unstubAllEnvs());

const fakeState = (id: string) => (globalThis as unknown as { __groupsFake: Map<string, { connectedAt: number | null }> }).__groupsFake.get(id);

async function line(ws: string, visibility: 'all' | 'restricted' = 'all') {
  const n = await createNumber(ws, ws, { provider: 'fake', visibility });
  await connectNumber(ws, n.id);
  const s = fakeState(n.id);
  if (s) s.connectedAt = Date.now() - 5000;
  await getDb().prepare("UPDATE groups_numbers SET status = 'connected' WHERE id = ?").run(n.id);
  return (await getNumberRowById(n.id))!;
}

let seq = 0;
const msg = (chatId: string, sender: string, body = 'hola'): InboundEvent =>
  ({
    type: 'message',
    chatId,
    isGroup: chatId.endsWith('@g.us'),
    ...(chatId.endsWith('@g.us') ? { chatName: `Grupo ${chatId.slice(-6, -5)}` } : {}),
    fromMe: false,
    senderPhone: sender,
    senderName: 'Persona',
    providerMessageId: `brief-${++seq}-${Math.random().toString(36).slice(2)}`,
    body,
    timestamp: new Date(Date.now() - 30 * 60_000).toISOString(),
  }) as InboundEvent;

const ids = (b: DailyBrief, kind: string) => b.items.find((i) => i.kind === kind)?.chats.map((c) => c.id) ?? [];
const count = (b: DailyBrief, kind: string) => b.items.find((i) => i.kind === kind)?.count ?? 0;

describe('resumen del día: lo puro', () => {
  it('el día local tiene que ser una fecha de verdad', () => {
    expect(cleanDay('2026-11-23')).toBe('2026-11-23');
    expect(cleanDay('2026-02-30')).toBeNull();
    expect(cleanDay('ayer')).toBeNull();
    expect(cleanDay(undefined)).toBeNull();
    const now = new Date('2026-11-23T12:00:00Z');
    expect(cleanDayEnd('2026-11-24T03:00:00Z', now).toISOString()).toBe('2026-11-24T03:00:00.000Z');
    // Fuera de rango (pasado o más de 26 horas): 24 horas desde ahora.
    expect(cleanDayEnd('2026-11-20T03:00:00Z', now).toISOString()).toBe('2026-11-24T12:00:00.000Z');
    expect(cleanDayEnd('basura', now).toISOString()).toBe('2026-11-24T12:00:00.000Z');
  });

  it('los nombres van limpios, cortos y con los teléfonos ocultos si corresponde', () => {
    expect(briefName('Grupo\nde prueba\u0007')).toBe('Grupo de prueba');
    expect(briefName('x'.repeat(200))).toHaveLength(80);
    expect(briefName('Cliente +54 9 11 0000-0301', true)).not.toContain('0000-0301');
    // Marcas invisibles (dirección, ancho cero) fuera: un teléfono cortado por una igual queda oculto.
    expect(briefName('Grupo \u202edado vuelta\u2066')).toBe('Grupo dado vuelta');
    expect(briefName('Cliente +54 9 11 0000\u200b-0302', true)).not.toMatch(/0000.?-?0302/);
    expect(briefName('Cliente +54 9 11 0000\u061c-0303', true)).not.toMatch(/0000.?-?0303/);
    expect(briefName('Cliente +54 9 11 0000\u200d-0304', true)).not.toMatch(/0000.?-?0304/);
    // Los emojis compuestos y la escritura con ZWNJ siguen enteros.
    expect(briefName('Familia \u{1f468}\u200d\u{1f469}\u200d\u{1f467}')).toBe('Familia \u{1f468}\u200d\u{1f469}\u200d\u{1f467}');
    expect(briefName('\u0645\u06cc\u200c\u062e\u0648\u0627\u0645')).toBe('\u0645\u06cc\u200c\u062e\u0648\u0627\u0645');
  });

  it('el email sale entre las 8 y las 11 de la persona, una vez por día', () => {
    const at = new Date('2026-11-23T12:30:00Z');
    expect(briefEmailDue('America/Argentina/Buenos_Aires', null, at)).toBe('2026-11-23');
    expect(briefEmailDue('America/Argentina/Buenos_Aires', '2026-11-23', at)).toBeNull();
    expect(briefEmailDue('UTC', null, at)).toBeNull();
    expect(briefEmailDue('', null, new Date('2026-11-23T09:00:00Z'))).toBe('2026-11-23');
  });
});

describe('Lines: solo lo que la persona ve', () => {
  it('líneas restringidas, acceso por etiqueta y otro workspace no entran', async () => {
    const w = await workspaceWithMember('brief-lines');
    const open = await line(w.owner.id, 'all');
    const closed = await line(w.owner.id, 'restricted');
    const foreign = await line(w.stranger.id, 'all');
    await ingestEvents(open, [msg(`${A}@s.whatsapp.net`, A), msg('120363000000000501@g.us', B)]);
    await ingestEvents(closed, [msg(`${B}@s.whatsapp.net`, B), msg('120363000000000502@g.us', C)]);
    await ingestEvents(foreign, [msg(`${C}@s.whatsapp.net`, C)]);
    const all = (await listChats(w.owner.id, w.owner.id)).rows;
    const dmOpen = all.find((c) => c.numberId === open.id && c.kind === 'dm')!;
    const groupOpen = all.find((c) => c.numberId === open.id && c.kind === 'group')!;
    const dmClosed = all.find((c) => c.numberId === closed.id && c.kind === 'dm')!;
    const groupClosed = all.find((c) => c.numberId === closed.id && c.kind === 'group')!;
    // Las dos asignadas a la persona: la de la línea que no ve no puede entrar.
    await updateChat(w.owner.id, dmOpen.id, { assignedTo: w.member.id }, w.owner.id);
    await updateChat(w.owner.id, dmClosed.id, { assignedTo: w.member.id }, w.owner.id);

    const member = await groupsViewer(w.owner.id, w.member.id, 'member');
    const b = await linesBrief(member);
    expect(ids(b, 'waiting')).toEqual([dmOpen.id]);
    expect(count(b, 'waiting')).toBe(1);
    expect(ids(b, 'groups')).toEqual([groupOpen.id]);
    expect(JSON.stringify(b)).not.toContain(dmClosed.id);
    expect(JSON.stringify(b)).not.toContain(groupClosed.id);
    // El owner ve las dos líneas (sus grupos sin asignar), pero lo asignado es de la persona.
    const owner = await linesBrief(await groupsViewer(w.owner.id, w.owner.id, 'owner'));
    expect(count(owner, 'waiting')).toBe(0);
    expect(ids(owner, 'groups').sort()).toEqual([groupOpen.id, groupClosed.id].sort());
    // Otro workspace: nada de este.
    const stranger = await linesBrief(await groupsViewer(w.stranger.id, w.stranger.id, 'owner'));
    expect(JSON.stringify(stranger)).not.toContain(dmOpen.id);
    expect(count(stranger, 'waiting')).toBe(0);

    // Acceso por etiqueta: sin la etiqueta, solo lo asignado (que sigue en su línea).
    await updatePlatformSettings(w.owner.id, { labelAccess: true });
    const restricted = await linesBrief(await groupsViewer(w.owner.id, w.member.id, 'member'));
    expect(ids(restricted, 'waiting')).toEqual([dmOpen.id]);
    expect(count(restricted, 'groups')).toBe(0);
  });

  it('tickets, tareas y menciones de chats que ve; nunca el texto de una nota', async () => {
    const w = await workspaceWithMember('brief-more');
    const open = await line(w.owner.id, 'all');
    const closed = await line(w.owner.id, 'restricted');
    await ingestEvents(open, [msg('120363000000000511@g.us', A)]);
    await ingestEvents(closed, [msg('120363000000000512@g.us', B)]);
    const all = (await listChats(w.owner.id, w.owner.id)).rows;
    const seen = all.find((c) => c.numberId === open.id)!;
    const hidden = all.find((c) => c.numberId === closed.id)!;
    const { createTicket } = await import('@/lib/groups-tickets');
    await createTicket(w.owner.id, w.owner.id, { chatId: seen.id, title: 'Uno' });
    await createTicket(w.owner.id, w.owner.id, { chatId: hidden.id, title: 'Dos' });
    // Uno por vencer en cada chat (en una hora: no vencido, así el cron de SLA de otro test no lo toma): en riesgo solo
    // el que se ve.
    await getDb().prepare('UPDATE groups_tickets SET first_response_due_at = ? WHERE user_id = ?').run(new Date(Date.now() + 60 * 60_000).toISOString(), w.owner.id);
    for (const chatId of [seen.id, hidden.id]) {
      await createNotification({ userId: w.member.id, type: 'mention', title: 'x', body: SECRET, href: `/app/lines/inbox/${chatId}`, sourceType: 'groups_chat', sourceId: chatId });
      // Una tarea de la persona en cada chat, para hoy; y otra para la semana que viene (no cuenta).
      await createGroupTask(w.owner.id, w.owner.id, { chatId, title: SECRET, ownerId: w.member.id, dueAt: new Date(Date.now() + 60 * 60_000).toISOString() });
      await createGroupTask(w.owner.id, w.owner.id, { chatId, title: SECRET, ownerId: w.member.id, dueAt: new Date(Date.now() + 7 * 86_400_000).toISOString() });
    }
    // Un aviso de mención de un chat de verdad de otro workspace tampoco entra.
    const foreign = await line(w.stranger.id);
    await ingestEvents(foreign, [msg('120363000000000513@g.us', C)]);
    const foreignChat = (await listChats(w.stranger.id, w.stranger.id)).rows[0];
    await createNotification({ userId: w.member.id, type: 'mention', title: 'x', href: '/', sourceType: 'groups_chat', sourceId: foreignChat.id });
    const b = await linesBrief(await groupsViewer(w.owner.id, w.member.id, 'member'));
    expect(count(b, 'tasks')).toBe(1);
    expect(ids(b, 'tasks')).toEqual([seen.id]);
    expect(count(b, 'tickets')).toBe(1);
    expect(ids(b, 'tickets')).toEqual([seen.id]);
    expect(count(b, 'sla')).toBe(1);
    expect(count(b, 'mentions')).toBe(1);
    expect(ids(b, 'mentions')).toEqual([seen.id]);
    expect(JSON.stringify(b)).not.toContain(SECRET);
    expect(JSON.stringify(b)).not.toContain(hidden.id);
    expect(JSON.stringify(b)).not.toContain(foreignChat.id);
    // El owner ve los dos chats: dos de cada cosa.
    const owner = await linesBrief(await groupsViewer(w.owner.id, w.owner.id, 'owner'));
    expect(count(owner, 'tickets')).toBe(2);
  });

  it('con los teléfonos ocultos, los nombres van ocultos', async () => {
    const w = await workspaceWithMember('brief-mask');
    const n = await line(w.owner.id);
    await ingestEvents(n, [{ ...msg(`${A}@s.whatsapp.net`, A), senderName: '' } as InboundEvent]);
    const chat = (await listChats(w.owner.id, w.owner.id)).rows[0];
    await getDb().prepare("UPDATE groups_chats SET name = '' WHERE id = ?").run(chat.id);
    await updateChat(w.owner.id, chat.id, { assignedTo: w.member.id }, w.owner.id);
    await updatePlatformSettings(w.owner.id, { maskRoles: ['member'] });
    const b = await linesBrief(await groupsViewer(w.owner.id, w.member.id, 'member'));
    expect(ids(b, 'waiting')).toEqual([chat.id]);
    expect(JSON.stringify(b)).not.toContain(A);
  });
});

describe('Inbox: solo el de la persona', () => {
  it('por responder, grupos sin leer, recordatorios y menciones; el Inbox de otra persona nunca', async () => {
    const w = await workspaceWithMember('brief-inbox');
    const mine = await createAccount(w.member.id, { kind: 'whatsapp', provider: 'fake', address: '+54 9 00 0000-0399' });
    const theirs = await createAccount(w.friend.id, { kind: 'whatsapp', provider: 'fake', address: '+54 9 00 0000-0398' });
    const dm = await upsertThread(mine, { externalId: `${A}@s.whatsapp.net`, kind: 'dm', handle: A });
    await addMessage(dm, { externalId: 'b-1', fromMe: false, body: 'consulta', senderHandle: A });
    const group = await upsertThread(mine, { externalId: '120363000000000521@g.us', kind: 'group', handle: '' });
    await addMessage(group, { externalId: 'b-2', fromMe: false, body: '@5490000000399 mirá', senderHandle: B, meta: JSON.stringify({ mentions: ['5490000000399'] }) });
    // Una mención a otro número no cuenta.
    await addMessage(group, { externalId: 'b-2b', fromMe: false, body: '@5490000000398 otra', senderHandle: B, meta: JSON.stringify({ mentions: ['5490000000398'] }) });
    const other = await upsertThread(theirs, { externalId: `${C}@s.whatsapp.net`, kind: 'dm', handle: C });
    await addMessage(other, { externalId: 'b-3', fromMe: false, body: 'para otra persona', senderHandle: C });
    // El recordatorio vence dentro de un mes (y se mira desde entonces): uno vencido hoy lo dispararía el cron de
    // otro test que comparte la base.
    const month = Date.now() + 30 * 86_400_000;
    await getDb().prepare('UPDATE inbox_threads SET follow_up_at = ? WHERE id = ?').run(new Date(month).toISOString(), dm.id);

    const b = await inboxBrief(w.member.id);
    expect(ids(b, 'reply')).toEqual([dm.id]);
    expect(ids(b, 'unreadGroups')).toEqual([group.id]);
    expect(count(b, 'reminders')).toBe(0);
    expect(ids(await inboxBrief(w.member.id, new Date(month + 60_000)), 'reminders')).toEqual([dm.id]);
    expect(count(b, 'groupMentions')).toBe(1);
    expect(ids(b, 'groupMentions')).toEqual([group.id]);
    expect(JSON.stringify(b)).not.toContain(other.id);
    expect(JSON.stringify(b)).not.toContain('mirá');
    // Marcado como interno en el workspace: ya no está por responder (como la vista).
    await setInternalContact(w.owner.id, w.owner.id, A, true);
    expect(count(await inboxBrief(w.member.id, new Date(), await loadInternalSet(w.owner.id)), 'reply')).toBe(0);
    const friend = await inboxBrief(w.friend.id);
    expect(JSON.stringify(friend)).not.toContain(dm.id);
    expect(ids(friend, 'reply')).toEqual([other.id]);
  });
});

describe('resumen del día: rutas', () => {
  it('Lines: anónimo 401, cada uno ve lo suyo; cerrar es por persona y por día', async () => {
    const w = await workspaceWithMember('brief-route');
    const n = await line(w.owner.id);
    await ingestEvents(n, [msg(`${A}@s.whatsapp.net`, A)]);
    const chat = (await listChats(w.owner.id, w.owner.id)).rows[0];
    await updateChat(w.owner.id, chat.id, { assignedTo: w.member.id }, w.owner.id);
    const route = await import('@/app/api/groups/brief/route');
    const get = (day = '2026-11-23') => route.GET(new Request(`http://x/api/groups/brief?day=${day}`));
    // La tarjeta arranca apagada: se prende para cada uno (como en Ajustes).
    for (const u of [w.owner, w.member, w.friend, w.stranger]) await setBriefCard(u.id, true);
    for (const r of roles(w)) {
      session.user = r.user;
      const res = await get();
      if (r.name === 'anonymous') {
        expect(res.status).toBe(401);
        continue;
      }
      expect(res.status).toBe(200);
      const body = (await res.json()) as { brief: DailyBrief; dismissed: boolean };
      if (r.name === 'teammate') expect(ids(body.brief, 'waiting')).toEqual([chat.id]);
      else expect(count(body.brief, 'waiting')).toBe(0);
      if (r.name === 'other_workspace') expect(JSON.stringify(body)).not.toContain(chat.id);
    }
    session.user = asMember(w.owner, w.member);
    expect((await get('mañana')).status).toBe(400);
    expect((await route.POST(new Request('http://x', { method: 'POST', body: JSON.stringify({ action: 'dismiss', day: '2026-11-23' }) }))).status).toBe(200);
    expect(((await (await get()).json()) as { dismissed: boolean }).dismissed).toBe(true);
    expect(((await (await get('2026-11-24')).json()) as { dismissed: boolean }).dismissed).toBe(false);
    // Cerrarla una persona no la cierra para otra.
    session.user = asMember(w.owner, w.friend);
    expect(((await (await get()).json()) as { dismissed: boolean }).dismissed).toBe(false);
    expect(await briefDismissed(w.member.id, briefKey('lines', w.owner.id), '2026-11-23')).toBe(true);
    // Es por workspace: en el suyo propio no quedó cerrada; Inbox tampoco.
    expect(await briefDismissed(w.member.id, briefKey('lines', w.member.id), '2026-11-23')).toBe(false);
    expect(await briefDismissed(w.member.id, briefKey('inbox'), '2026-11-23')).toBe(false);
    // Deshacer (la persona que la cerró).
    session.user = asMember(w.owner, w.member);
    expect((await route.POST(new Request('http://x', { method: 'POST', body: JSON.stringify({ action: 'restore' }) }))).status).toBe(200);
    expect(((await (await get()).json()) as { dismissed: boolean }).dismissed).toBe(false);
  });

  it('Inbox: la tarjeta que arma la página (su día en su zona; cerrada, nada)', async () => {
    const w = await workspaceWithMember('brief-page');
    const now = new Date('2026-11-23T02:00:00Z');
    expect(await serverLocalDay(w.member.id, now)).toBe('2026-11-23');
    await getDb().prepare("UPDATE users SET time_zone = 'America/Argentina/Buenos_Aires' WHERE id = ?").run(w.member.id);
    expect(await serverLocalDay(w.member.id, now)).toBe('2026-11-22');
    // La que eligió para el email gana.
    await setBriefEmail(w.member.id, false, 'Asia/Tokyo');
    expect(await serverLocalDay(w.member.id, now)).toBe('2026-11-23');
    // Apagada (como arranca): nada.
    expect(await inboxBriefPayload(w.member.id, '2026-11-23')).toEqual(briefOff('2026-11-23'));
    await setBriefCard(w.member.id, true);
    await setBriefCard(w.friend.id, true);
    const open = await inboxBriefPayload(w.member.id, '2026-11-23');
    expect(open).toMatchObject({ day: '2026-11-23', dismissed: false, email: false });
    expect(open.brief?.app).toBe('inbox');
    await dismissBrief(w.member.id, briefKey('inbox'), '2026-11-23');
    expect(await inboxBriefPayload(w.member.id, '2026-11-23')).toEqual({ day: '2026-11-23', dismissed: true, email: false, brief: null });
    // De otra persona no cambia nada.
    expect((await inboxBriefPayload(w.friend.id, '2026-11-23')).dismissed).toBe(false);
  });

  it('Inbox y el email: de la persona real; anónimo 401', async () => {
    const w = await workspaceWithMember('brief-route-inbox');
    const inbox = await import('@/app/api/inbox/brief/route');
    const pref = await import('@/app/api/daily-brief/route');
    session.user = null;
    expect((await inbox.GET(new Request('http://x/api/inbox/brief?day=2026-11-23'))).status).toBe(401);
    expect((await pref.GET()).status).toBe(401);
    session.user = asMember(w.owner, w.member);
    await setBriefCard(w.member.id, true);
    expect((await inbox.GET(new Request('http://x/api/inbox/brief?day=2026-11-23'))).status).toBe(200);
    expect((await pref.PATCH(new Request('http://x', { method: 'PATCH', body: JSON.stringify({ email: 'yes' }) }))).status).toBe(400);
    expect((await pref.PATCH(new Request('http://x', { method: 'PATCH', body: JSON.stringify({ email: true, timeZone: 'America/Argentina/Buenos_Aires' }) }))).status).toBe(200);
    expect(((await getDb().prepare('SELECT time_zone FROM daily_brief_prefs WHERE user_id = ?').get(w.member.id)) as { time_zone: string }).time_zone).toBe('America/Argentina/Buenos_Aires');
    expect(await briefEmailOn(w.member.id)).toBe(true);
    expect(await briefEmailOn(w.owner.id)).toBe(false);
    session.user = asOwner(w.owner);
    expect(((await (await pref.GET()).json()) as { email: boolean }).email).toBe(false);
  });
});

describe('resumen del día: la baja del email sin sesión', () => {
  it('el token: firmado, de esta baja y de esa persona', () => {
    const token = briefUnsubscribeToken('user-a')!;
    expect(parseBriefUnsubscribeToken(token)).toEqual({ userId: 'user-a' });
    const [prefix, body, sig] = token.split('.');
    // Otra persona con la misma firma, firma cambiada, sin prefijo o con partes de más: no.
    expect(parseBriefUnsubscribeToken(`${prefix}.${Buffer.from('user-b').toString('base64url')}.${sig}`)).toBeNull();
    expect(parseBriefUnsubscribeToken(`${prefix}.${body}.${sig.slice(0, -1)}x`)).toBeNull();
    expect(parseBriefUnsubscribeToken(`${body}.${sig}`)).toBeNull();
    expect(parseBriefUnsubscribeToken(`${token}.x`)).toBeNull();
    expect(parseBriefUnsubscribeToken(null)).toBeNull();
    expect(parseBriefUnsubscribeToken('x'.repeat(500))).toBeNull();
    // Un token de los emails de ciclo de vida no sirve acá.
    expect(parseBriefUnsubscribeToken(unsubscribeToken('user-a', 'all'))).toBeNull();
    expect(briefUnsubscribeHeaders(null)).toEqual({});
    // En producción, el clic único solo con https.
    vi.stubEnv('NODE_ENV', 'production');
    try {
      expect(briefUnsubscribeHeaders({ oneClickUrl: 'http://x/api/daily-brief/unsubscribe?t=1' })).toEqual({});
      expect(briefUnsubscribeHeaders({ oneClickUrl: 'https://x/api/daily-brief/unsubscribe?t=1' })['List-Unsubscribe-Post']).toBe('List-Unsubscribe=One-Click');
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('el POST de un clic apaga solo el email de esa persona; sin token válido, 400', async () => {
    const w = await workspaceWithMember('brief-unsub');
    await setBriefEmail(w.member.id, true);
    await setBriefEmail(w.friend.id, true);
    const route = await import('@/app/api/daily-brief/unsubscribe/route');
    const post = (query: string, body?: unknown) =>
      route.POST(new NextRequest(`http://x/api/daily-brief/unsubscribe${query}`, { method: 'POST', headers: { 'x-forwarded-for': '10.9.8.7' }, body: body === undefined ? 'List-Unsubscribe=One-Click' : JSON.stringify(body) }));
    session.user = null;
    expect((await post('?t=nada')).status).toBe(400);
    expect((await post('', { token: `${briefUnsubscribeToken(w.member.id)}x` })).status).toBe(400);
    expect((await post(`?t=${encodeURIComponent(briefUnsubscribeToken('no-existe')!)}`)).status).toBe(400);
    expect(await briefEmailOn(w.member.id)).toBe(true);
    // Los buenos no cuentan para el límite por IP (los clics únicos llegan desde servidores compartidos).
    for (let i = 0; i < 35; i++) expect((await post(`?t=${encodeURIComponent(briefUnsubscribeToken(w.owner.id)!)}`)).status).toBe(200);
    // El clic único del cliente de correo (token en la URL) y la página (token en el cuerpo).
    expect((await post(`?t=${encodeURIComponent(briefUnsubscribeToken(w.member.id)!)}`)).status).toBe(200);
    expect(await briefEmailOn(w.member.id)).toBe(false);
    expect(await briefEmailOn(w.friend.id)).toBe(true);
    expect((await post('', { token: briefUnsubscribeToken(w.friend.id) })).status).toBe(200);
    expect(await briefEmailOn(w.friend.id)).toBe(false);
  });
});

describe('resumen del día: el email', () => {
  /** Un workspace con un chat asignado a la integrante, que pidió el email (en UTC). */
  const mk = async (label: string) => {
    const w = await workspaceWithMember(label);
    const n = await line(w.owner.id);
    await ingestEvents(n, [msg(`${A}@s.whatsapp.net`, A)]);
    const chat = (await listChats(w.owner.id, w.owner.id)).rows[0];
    await updateChat(w.owner.id, chat.id, { assignedTo: w.member.id }, w.owner.id);
    await getDb().prepare("UPDATE users SET time_zone = 'UTC', active_team_id = ? WHERE id = ?").run(w.team.id, w.member.id);
    await setBriefEmail(w.member.id, true);
    return w;
  };

  it('solo a quien lo pidió, una vez por día, con nombres y sin textos; no sale si no hay nada', async () => {
    const w = await workspaceWithMember('brief-email');
    const n = await line(w.owner.id);
    await ingestEvents(n, [msg(`${A}@s.whatsapp.net`, A, SECRET)]);
    const chat = (await listChats(w.owner.id, w.owner.id)).rows[0];
    await updateChat(w.owner.id, chat.id, { assignedTo: w.member.id }, w.owner.id);
    await getDb().prepare("UPDATE users SET time_zone = 'UTC', active_team_id = ? WHERE id = ?").run(w.team.id, w.member.id);
    await getDb().prepare("UPDATE users SET time_zone = 'UTC' WHERE id = ?").run(w.friend.id);
    await setBriefEmail(w.member.id, true);
    await setBriefEmail(w.friend.id, true);
    const at = new Date('2026-11-23T09:00:00Z');

    expect(await sendDailyBriefEmails({ now: at })).toBe(1);
    expect(mail.sent).toHaveLength(1);
    expect(mail.sent[0].to).toBe(w.member.email);
    expect(mail.sent[0].text).toContain('1 chat waiting for your reply');
    expect(mail.sent[0].text).not.toContain(SECRET);
    expect(mail.sent[0].html).not.toContain(SECRET);
    // Baja de un clic (RFC 8058): encabezados con el POST firmado y un link a la confirmación en el pie.
    const headers = mail.sent[0].headers ?? {};
    expect(headers['List-Unsubscribe-Post']).toBe('List-Unsubscribe=One-Click');
    const oneClick = /^<(.+)>$/.exec(headers['List-Unsubscribe'] ?? '')?.[1] ?? '';
    expect(oneClick).toMatch(/\/api\/daily-brief\/unsubscribe\?t=db1\./);
    expect(parseBriefUnsubscribeToken(new URL(oneClick).searchParams.get('t'))).toEqual({ userId: w.member.id });
    expect(mail.sent[0].text).toMatch(/Unsubscribe from this email: \S+\/en\/email\/unsubscribe\?t=db1\./);
    expect(mail.sent[0].html).toContain('/en/email/unsubscribe?t=db1.');
    // El mismo día no sale otra vez; el que no tenía nada tampoco recibió.
    expect(await sendDailyBriefEmails({ now: new Date('2026-11-23T10:00:00Z') })).toBe(0);
    // Fuera de hora, nada; al otro día, sí.
    expect(await sendDailyBriefEmails({ now: new Date('2026-11-24T20:00:00Z') })).toBe(0);
    expect(await sendDailyBriefEmails({ now: new Date('2026-11-24T08:30:00Z') })).toBe(1);
    // Apagado: no sale más.
    await setBriefEmail(w.member.id, false);
    expect(await sendDailyBriefEmails({ now: new Date('2026-11-25T08:30:00Z') })).toBe(0);
  });

  it('no sale si el workspace pide dos pasos y no los tiene, si le apagaron Lines, si ya no es parte o si es invitada', async () => {
    const at = () => new Date(`2026-12-${String(++day).padStart(2, '0')}T09:00:00Z`);
    let day = 0;
    // Cada caso: primero sale (el control), después de la restricción ya no.
    const blocked = async (label: string, restrict: (w: Awaited<ReturnType<typeof mk>>) => Promise<unknown>) => {
      const w = await mk(label);
      mail.sent = [];
      expect(await sendDailyBriefEmails({ now: at() })).toBe(1);
      expect(mail.sent.map((m) => m.to)).toEqual([w.member.email]);
      await restrict(w);
      mail.sent = [];
      expect(await sendDailyBriefEmails({ now: at() })).toBe(0);
      expect(mail.sent).toEqual([]);
    };
    await blocked('brief-mfa', (w) => getDb().prepare('UPDATE teams SET require_mfa = 1 WHERE id = ?').run(w.team.id));
    await blocked('brief-off', (w) => saveWorkspaceAppRule(w.owner.id, 'groups', { mode: 'some', people: [w.friend.id], teams: [], denied: [] }, w.owner.id));
    await blocked('brief-gone', (w) => getDb().prepare('DELETE FROM team_members WHERE team_id = ? AND user_id = ?').run(w.team.id, w.member.id));
    await blocked('brief-guest', (w) => getDb().prepare("UPDATE team_members SET role = 'guest' WHERE team_id = ? AND user_id = ?").run(w.team.id, w.member.id));
  });

  it('el email: si un tick no llega a todos, el próximo empieza por quienes quedaron', async () => {
    // Solo estas dos lo piden (los de los tests de arriba, no).
    await getDb().prepare('UPDATE daily_brief_prefs SET email = 0').run();
    const a = await mk('brief-turn-a');
    const b = await mk('brief-turn-b');
    const now = new Date('2026-12-20T09:00:00Z');
    mail.sent = [];
    expect(await sendDailyBriefEmails({ now, limit: 1 })).toBe(1);
    const first = mail.sent.map((m) => m.to);
    expect(await sendDailyBriefEmails({ now: new Date(now.getTime() + 60 * 60_000), limit: 1 })).toBe(1);
    // Los dos, cada uno una vez.
    expect([...mail.sent.map((m) => m.to)].sort()).toEqual([a.member.email, b.member.email].sort());
    expect(first).toHaveLength(1);
  });

  it('el fin del día local también con zonas de media hora', () => {
    const now = new Date('2026-11-23T10:00:00Z');
    // India (+5:30): son las 15:30, termina a las 18:30 UTC.
    expect(dayEndIn('Asia/Kolkata', now).toISOString()).toBe('2026-11-23T18:30:00.000Z');
    expect(dayEndIn('UTC', now).toISOString()).toBe('2026-11-24T00:00:00.000Z');
    expect(dayEndIn('no/existe', now).toISOString()).toBe('2026-11-24T00:00:00.000Z');
  });

  it('el texto del email en el idioma de la persona', () => {
    const brief: DailyBrief = { app: 'inbox', items: [{ kind: 'reply', count: 2, chatTotal: 2, chats: [{ id: 'x', name: 'Uno' }] }] };
    const es = buildBriefEmail([brief], 'es');
    expect(es.subject).toBe('Tu día en zerosoft');
    expect(es.text).toContain('2 chats por responder: Uno');
    const html = buildBriefEmail([{ app: 'inbox', items: [{ kind: 'reply', count: 1, chatTotal: 1, chats: [{ id: 'x', name: '<b>x</b>' }] }] }], 'en').html;
    expect(html).not.toContain('<b>x</b>');
  });
});

describe('la tarjeta "Hoy": apagada salvo que la persona la prenda', () => {
  it('arranca apagada para todos, también para quien ya tenía el email', async () => {
    const w = await workspaceWithMember('brief-card-default');
    expect(await briefCardOn(w.member.id)).toBe(false);
    // Una fila que ya existía (el email de la mañana) no la prende.
    await setBriefEmail(w.member.id, true, 'UTC');
    expect(await briefCardOn(w.member.id)).toBe(false);
    await setBriefCard(w.member.id, true);
    expect(await briefCardOn(w.member.id)).toBe(true);
    // Prenderla no toca el email ni la zona, y es de esa persona sola.
    expect(await briefEmailOn(w.member.id)).toBe(true);
    expect(await briefCardOn(w.owner.id)).toBe(false);
    await setBriefCard(w.member.id, false);
    expect(await briefCardOn(w.member.id)).toBe(false);
    expect(await briefEmailOn(w.member.id)).toBe(true);
  });

  it('apagada, las rutas no arman nada ni piden IA', async () => {
    const w = await workspaceWithMember('brief-card-off');
    const n = await line(w.owner.id);
    await ingestEvents(n, [msg(`${A}@s.whatsapp.net`, A)]);
    const lines = await import('@/app/api/groups/brief/route');
    const inbox = await import('@/app/api/inbox/brief/route');
    session.user = asOwner(w.owner);
    expect(await (await lines.GET(new Request('http://x/api/groups/brief?day=2026-11-23'))).json()).toEqual(briefOff('2026-11-23'));
    expect(await (await inbox.GET(new Request('http://x/api/inbox/brief?day=2026-11-23'))).json()).toEqual(briefOff('2026-11-23'));
    const digest = { method: 'POST', body: JSON.stringify({ action: 'digest', start: '2026-11-23T03:00:00.000Z', locale: 'es' }) };
    const linesDigest = await lines.POST(new Request('http://x', digest));
    expect(linesDigest.status).toBe(403);
    expect(await linesDigest.json()).toMatchObject({ error: 'brief_off' });
    expect((await inbox.POST(new Request('http://x', digest))).status).toBe(403);
    // Prendida, vuelve.
    await setBriefCard(w.owner.id, true);
    const on = (await (await lines.GET(new Request('http://x/api/groups/brief?day=2026-11-23'))).json()) as { off?: boolean; brief: DailyBrief | null };
    expect(on.off).toBeUndefined();
    expect(on.brief?.app).toBe('lines');
  });

  it('Ajustes: se prende y se apaga por la ruta, sin tocar el email', async () => {
    const w = await workspaceWithMember('brief-card-route');
    const pref = await import('@/app/api/daily-brief/route');
    const patch = (body: unknown) => pref.PATCH(new Request('http://x', { method: 'PATCH', body: JSON.stringify(body) }));
    session.user = asMember(w.owner, w.member);
    expect(await (await pref.GET()).json()).toEqual({ email: false, card: false });
    expect((await patch({ card: 'yes' })).status).toBe(400);
    expect((await patch({})).status).toBe(400);
    expect(await (await patch({ card: true })).json()).toEqual({ email: false, card: true });
    expect(await (await patch({ email: true })).json()).toEqual({ email: true, card: true });
    expect(await (await patch({ email: false, card: false })).json()).toEqual({ email: false, card: false });
    session.user = null;
    expect((await patch({ card: true })).status).toBe(401);
  });
});

it('dismissBrief y briefDismissed', async () => {
  const w = await workspaceWithMember('brief-dismiss');
  await dismissBrief(w.member.id, briefKey('inbox'), '2026-11-23');
  expect(await briefDismissed(w.member.id, briefKey('inbox'), '2026-11-23')).toBe(true);
  expect(await briefDismissed(w.member.id, briefKey('inbox'), '2026-11-24')).toBe(false);
});
