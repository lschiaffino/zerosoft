/**
 * Exportaciones programadas de Lines e Inbox (lib/chat-exports.ts): las reglas puras, el acceso a las rutas (anónimo,
 * otro workspace, member, admin), a quiénes se puede mandar, el claim del cron (sale una vez por turno) y que cada
 * persona reciba solo lo suyo. Números, nombres y textos inventados.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import type { SessionUser } from '@/lib/session';
import { getClient, getDb } from '@/lib/db';
import { connectNumber, createNumber, getNumberRowById, ingestEvents, listChats } from '@/lib/groups';
import { resetFakeProvider } from '@/lib/groups-provider-fake';
import type { InboundEvent } from '@/lib/groups-provider';
import { createGroupTask } from '@/lib/groups-tasks';
import { addMessage, createAccount, upsertThread } from '@/lib/inbox/core';
import { setMemberRole } from '@/lib/teams';
import { cleanExportInput, exportPeriodStart, nextExportRun, ExportInputError } from '@/lib/chat-exports-shared';
import { buildExportEmail, runDueExports } from '@/lib/chat-exports';
import migration from '@/lib/schema/migration-files/20261223_1356_chat_scheduled_exports';
import { asMember, asOwner, workspaceWithMember } from './access-helpers';

const session = vi.hoisted(() => ({ user: null as SessionUser | null }));
vi.mock('@/lib/session', async (orig) => ({ ...((await orig()) as object), getCurrentUser: async () => session.user }));
type Sent = { to: string; subject: string; text: string; attachments?: Array<{ filename: string; content: string }> };
const mail = vi.hoisted(() => ({ sent: [] as Sent[], fail: false }));
vi.mock('@/lib/email', async (orig) => ({
  ...((await orig()) as object),
  sendEmail: async (o: Sent) => {
    mail.sent.push(o);
    return mail.fail ? { ok: false, error: 'rejected' } : { ok: true };
  },
}));

const linesRoute = await import('@/app/api/groups/exports/route');
const inboxRoute = await import('@/app/api/inbox/exports/route');
const linesDownload = await import('@/app/api/groups/export/route');
const inboxDownload = await import('@/app/api/inbox/export/route');

const A = '5490000000701';
const B = '5490000000702';

beforeEach(() => {
  vi.stubEnv('GROUPS_FAKE', '1');
  vi.stubEnv('RATE_LIMIT_DISABLED', 'true');
  resetFakeProvider();
  mail.sent = [];
  mail.fail = false;
});
afterEach(() => vi.unstubAllEnvs());

const req = (method: string, url: string, body?: unknown) =>
  new NextRequest(`http://x${url}`, { method, headers: { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) }) as never;

const fakeState = (id: string) => (globalThis as unknown as { __groupsFake: Map<string, { connectedAt: number | null }> }).__groupsFake.get(id);

async function line(ws: string) {
  const n = await createNumber(ws, ws, { provider: 'fake', visibility: 'all' });
  await connectNumber(ws, n.id);
  const s = fakeState(n.id);
  if (s) s.connectedAt = Date.now() - 5000;
  await getDb().prepare("UPDATE groups_numbers SET status = 'connected' WHERE id = ?").run(n.id);
  return (await getNumberRowById(n.id))!;
}

let seq = 0;
const msg = (chatId: string, sender: string): InboundEvent =>
  ({
    type: 'message',
    chatId,
    isGroup: false,
    fromMe: false,
    senderPhone: sender,
    senderName: 'Persona',
    providerMessageId: `exp-${++seq}-${Math.random().toString(36).slice(2)}`,
    body: 'hola',
    timestamp: new Date(Date.now() - 30 * 60_000).toISOString(),
  }) as InboundEvent;

const WEEKLY = { kind: 'tickets', freq: 'weekly', time: '09:00', weekday: 1, timezone: 'America/Argentina/Buenos_Aires' };

describe('exportaciones programadas: lo puro', () => {
  it('valida qué, cada cuánto y a quién', () => {
    expect(cleanExportInput('lines', { ...WEEKLY, recipients: ['u1', 'u1'] })).toEqual({
      kind: 'tickets',
      freq: 'weekly',
      time: '09:00',
      weekday: 1,
      dayOfMonth: 1,
      timezone: 'America/Argentina/Buenos_Aires',
      recipients: ['u1'],
    });
    const code = (app: 'lines' | 'inbox', raw: unknown) => {
      try {
        cleanExportInput(app, raw);
        return 'ok';
      } catch (e) {
        return (e as ExportInputError).code;
      }
    };
    expect(code('lines', { ...WEEKLY, recipients: [] })).toBe('export_no_recipients');
    expect(code('lines', { ...WEEKLY, kind: 'messages', recipients: ['u'] })).toBe('invalid_export_kind');
    expect(code('inbox', { ...WEEKLY, kind: 'tickets' })).toBe('invalid_export_kind');
    expect(code('inbox', { ...WEEKLY, kind: 'chats', freq: 'cron' })).toBe('invalid_recurrence');
    expect(code('inbox', { ...WEEKLY, kind: 'chats', time: '25:00' })).toBe('invalid_time');
    expect(code('inbox', { kind: 'chats', freq: 'monthly', time: '08:00', dayOfMonth: 31 })).toBe('invalid_day_of_month');
    expect(code('lines', { ...WEEKLY, recipients: Array.from({ length: 11 }, (_, i) => `u${i}`) })).toBe('export_too_many_recipients');
    // Inbox va siempre a la persona: los destinatarios que mande la pantalla no cuentan. Una zona rara cae en UTC.
    expect(cleanExportInput('inbox', { kind: 'chats', freq: 'daily', time: '7:30', timezone: 'Nada/Nada', recipients: ['x'] })).toMatchObject({ time: '07:30', timezone: 'UTC', recipients: [] });
  });

  it('la próxima corrida respeta el día, la hora y la zona', () => {
    // Lunes 9:00 en Buenos Aires (UTC-3) = 12:00 UTC. Desde el miércoles 23/12/2026, el lunes 28.
    expect(nextExportRun({ freq: 'weekly', time: '09:00', weekday: 1, dayOfMonth: 1, timezone: 'America/Argentina/Buenos_Aires' }, new Date('2026-12-23T15:00:00Z'))?.toISOString()).toBe('2026-12-28T12:00:00.000Z');
    expect(nextExportRun({ freq: 'daily', time: '09:00', weekday: 1, dayOfMonth: 1, timezone: 'UTC' }, new Date('2026-12-23T08:59:00Z'))?.toISOString()).toBe('2026-12-23T09:00:00.000Z');
    // Estrictamente después: a la hora justa, la de mañana.
    expect(nextExportRun({ freq: 'daily', time: '09:00', weekday: 1, dayOfMonth: 1, timezone: 'UTC' }, new Date('2026-12-23T09:00:00Z'))?.toISOString()).toBe('2026-12-24T09:00:00.000Z');
    expect(nextExportRun({ freq: 'monthly', time: '06:00', weekday: 1, dayOfMonth: 1, timezone: 'UTC' }, new Date('2026-12-23T00:00:00Z'))?.toISOString()).toBe('2027-01-01T06:00:00.000Z');
    expect(exportPeriodStart('weekly', new Date('2026-12-28T12:00:00Z')).toISOString()).toBe('2026-12-21T12:00:00.000Z');
    expect(exportPeriodStart('monthly', new Date('2026-12-28T12:00:00Z')).toISOString()).toBe('2026-11-28T12:00:00.000Z');
  });

  it('el mail dice qué es y dónde apagarlo, en el idioma de la persona', () => {
    const es = buildExportEmail('lines', 'tickets', 'weekly', 3, 'es');
    expect(es.subject).toContain('Lines');
    expect(es.text).toContain('/app/lines/settings?tab=exports');
    const empty = buildExportEmail('inbox', 'chats', 'daily', 0, 'en');
    expect(empty.text).toContain('/app/inbox/settings#exports');
    expect(empty.text).not.toEqual(buildExportEmail('inbox', 'chats', 'daily', 2, 'en').text);
  });

  it('la migración se puede correr dos veces', async () => {
    await migration.up(getClient());
    await migration.up(getClient());
  });
});

describe('Lines: rutas y acceso', () => {
  it('anónimo 401, member 403; el admin crea, edita, manda y borra; otro workspace no ve ni toca', async () => {
    const w = await workspaceWithMember('exp-acc');
    session.user = null;
    expect((await linesRoute.GET()).status).toBe(401);
    session.user = asMember(w.owner, w.member);
    expect((await linesRoute.GET()).status).toBe(403);
    expect((await linesRoute.POST(req('POST', '/api/groups/exports', { ...WEEKLY, recipients: [w.owner.id] }))).status).toBe(403);

    session.user = asOwner(w.owner);
    const list0 = (await (await linesRoute.GET()).json()) as { exports: unknown[]; people: Array<{ id: string }> };
    expect(list0.exports).toEqual([]);
    // Solo admins: el owner sí, las personas con rol member no.
    expect(list0.people.map((p) => p.id)).toEqual([w.owner.id]);
    const bad = await linesRoute.POST(req('POST', '/api/groups/exports', { ...WEEKLY, recipients: [w.member.id] }));
    expect(bad.status).toBe(400);
    expect(((await bad.json()) as { error: string }).error).toBe('invalid_recipients');

    const created = await linesRoute.POST(req('POST', '/api/groups/exports', { ...WEEKLY, recipients: [w.owner.id] }));
    expect(created.status).toBe(201);
    const exp = ((await created.json()) as { export: { id: string; nextRunAt: string; kind: string } }).export;
    expect(exp.kind).toBe('tickets');
    expect(Date.parse(exp.nextRunAt)).toBeGreaterThan(Date.now());

    // Otro workspace: no la ve y no la puede tocar.
    session.user = asOwner(w.stranger);
    expect(((await (await linesRoute.GET()).json()) as { exports: unknown[] }).exports).toEqual([]);
    expect((await linesRoute.PATCH(req('PATCH', '/api/groups/exports', { ...WEEKLY, id: exp.id, recipients: [w.stranger.id] }))).status).toBe(404);
    expect((await linesRoute.POST(req('POST', '/api/groups/exports', { id: exp.id, action: 'send' }))).status).toBe(404);
    expect((await linesRoute.DELETE(req('DELETE', `/api/groups/exports?id=${exp.id}`))).status).toBe(404);
    expect(mail.sent).toEqual([]);

    session.user = asOwner(w.owner);
    const patched = await linesRoute.PATCH(req('PATCH', '/api/groups/exports', { id: exp.id, kind: 'tasks', freq: 'monthly', time: '07:00', dayOfMonth: 5, timezone: 'UTC', recipients: [w.owner.id] }));
    expect(patched.status).toBe(200);
    expect(((await patched.json()) as { export: { kind: string; nextRunAt: string } }).export).toMatchObject({ kind: 'tasks' });

    // Mandar ahora: le llega al owner con el CSV; dos veces seguidas, la segunda espera.
    const sent = await linesRoute.POST(req('POST', '/api/groups/exports', { id: exp.id, action: 'send' }));
    expect(sent.status).toBe(200);
    expect(((await sent.json()) as { export: { lastStatus: string } }).export.lastStatus).toBe('sent');
    expect(mail.sent.map((m) => m.to)).toEqual([w.owner.email]);
    expect(mail.sent[0].attachments?.[0].filename).toMatch(/^lines-tasks-\d{4}-\d{2}-\d{2}\.csv$/);
    expect((await linesRoute.POST(req('POST', '/api/groups/exports', { id: exp.id, action: 'send' }))).status).toBe(429);

    expect((await linesRoute.DELETE(req('DELETE', `/api/groups/exports?id=${exp.id}`))).status).toBe(200);
    expect(((await (await linesRoute.GET()).json()) as { exports: unknown[] }).exports).toEqual([]);
  });

  it('la descarga de tareas sale como CSV, solo para admins', async () => {
    const w = await workspaceWithMember('exp-tasks');
    const n = await line(w.owner.id);
    await ingestEvents(n, [msg(`${A}@s.whatsapp.net`, A)]);
    const chat = (await listChats(w.owner.id, w.owner.id)).rows[0];
    await createGroupTask(w.owner.id, w.owner.id, { chatId: chat.id, title: 'Llamar', ownerId: w.member.id });
    session.user = asMember(w.owner, w.member);
    expect((await linesDownload.GET(req('GET', '/api/groups/export?type=tasks'))).status).toBe(403);
    session.user = asOwner(w.owner);
    const res = await linesDownload.GET(req('GET', '/api/groups/export?type=tasks'));
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('text/csv');
    const csv = await res.text();
    expect(csv.split('\n')[0]).toBe('title,status,priority,due_at,owner,chat,created_at,notes');
    expect(csv).toContain('Llamar,open');
  });
});

describe('el cron', () => {
  it('cada vencida sale una vez por turno, a los admins que siguen siéndolo, y la próxima queda puesta', async () => {
    const w = await workspaceWithMember('exp-cron');
    await setMemberRole(w.team.id, w.member.id, 'admin');
    const n = await line(w.owner.id);
    await ingestEvents(n, [msg(`${A}@s.whatsapp.net`, A), msg(`${B}@s.whatsapp.net`, B)]);
    session.user = asOwner(w.owner);
    const created = await linesRoute.POST(req('POST', '/api/groups/exports', { ...WEEKLY, kind: 'chats', recipients: [w.owner.id, w.member.id] }));
    const exp = ((await created.json()) as { export: { id: string } }).export;
    const due = new Date(Date.now() - 60_000).toISOString();
    await getDb().prepare('UPDATE chat_scheduled_exports SET next_run_at = ? WHERE id = ?').run(due, exp.id);

    // Dos corridas a la vez: una sola manda.
    const [a, b] = await Promise.all([runDueExports({ limit: 100 }), runDueExports({ limit: 100 })]);
    const mine = mail.sent.filter((m) => m.to === w.owner.email || m.to === w.member.email);
    expect(mine.map((m) => m.to).sort()).toEqual([w.owner.email, w.member.email].sort());
    expect(a + b).toBeGreaterThanOrEqual(1);
    const csv = mine[0].attachments![0].content;
    expect(csv.split('\n').filter(Boolean)).toHaveLength(3);
    const row = (await getDb().prepare('SELECT next_run_at, last_status, last_rows FROM chat_scheduled_exports WHERE id = ?').get(exp.id)) as { next_run_at: string; last_status: string; last_rows: number };
    expect(Date.parse(row.next_run_at)).toBeGreaterThan(Date.now());
    expect(row).toMatchObject({ last_status: 'sent', last_rows: 2 });

    // Ya no vence: otra corrida no manda nada.
    mail.sent = [];
    await runDueExports({ limit: 100 });
    expect(mail.sent.filter((m) => m.to === w.owner.email || m.to === w.member.email)).toEqual([]);

    // Quien pasó a member deja de recibirla; si nadie puede, queda dicho.
    await setMemberRole(w.team.id, w.member.id, 'member');
    await getDb().prepare('UPDATE chat_scheduled_exports SET next_run_at = ? WHERE id = ?').run(due, exp.id);
    await runDueExports({ limit: 100 });
    expect(mail.sent.filter((m) => m.to === w.member.email)).toEqual([]);
    expect(mail.sent.filter((m) => m.to === w.owner.email)).toHaveLength(1);
    await getDb().prepare('UPDATE chat_scheduled_exports SET next_run_at = ?, recipients = ? WHERE id = ?').run(due, JSON.stringify([w.member.id]), exp.id);
    await runDueExports({ limit: 100 });
    expect(((await getDb().prepare('SELECT last_status FROM chat_scheduled_exports WHERE id = ?').get(exp.id)) as { last_status: string }).last_status).toBe('no_recipients');
  });

  it('Inbox: le llegan solo sus chats y sus mensajes, nunca los de otra persona', async () => {
    const w = await workspaceWithMember('exp-inbox');
    const mine = await createAccount(w.member.id, { kind: 'whatsapp', provider: 'fake', address: '+54 9 00 0000-0799' });
    const theirs = await createAccount(w.friend.id, { kind: 'whatsapp', provider: 'fake', address: '+54 9 00 0000-0798' });
    const t1 = await upsertThread(mine, { externalId: `${A}@s.whatsapp.net`, kind: 'dm', handle: A, title: 'Cliente uno' });
    await addMessage(t1, { externalId: 'e-1', fromMe: false, body: 'pedido', senderHandle: A });
    const t2 = await upsertThread(theirs, { externalId: `${B}@s.whatsapp.net`, kind: 'dm', handle: B, title: 'Ajeno' });
    await addMessage(t2, { externalId: 'e-2', fromMe: false, body: 'secreto', senderHandle: B });

    session.user = null;
    expect((await inboxRoute.GET()).status).toBe(401);
    session.user = asMember(w.owner, w.member);
    const created = await inboxRoute.POST(req('POST', '/api/inbox/exports', { kind: 'messages', freq: 'daily', time: '08:00', timezone: 'UTC', recipients: [w.friend.id] }));
    expect(created.status).toBe(201);
    const exp = ((await created.json()) as { export: { id: string; recipients: string[] } }).export;
    expect(exp.recipients).toEqual([]);
    // La de otra persona del mismo workspace no se ve.
    session.user = asMember(w.owner, w.friend);
    expect(((await (await inboxRoute.GET()).json()) as { exports: unknown[] }).exports).toEqual([]);

    await getDb().prepare('UPDATE chat_scheduled_exports SET next_run_at = ? WHERE id = ?').run(new Date(Date.now() - 1000).toISOString(), exp.id);
    await runDueExports({ limit: 100 });
    const got = mail.sent.filter((m) => m.to === w.member.email || m.to === w.friend.email);
    expect(got.map((m) => m.to)).toEqual([w.member.email]);
    const csv = got[0].attachments![0].content;
    expect(csv).toContain('pedido');
    expect(csv).not.toContain('secreto');

    // La descarga de chats: los suyos.
    session.user = asMember(w.owner, w.member);
    const dl = await inboxDownload.GET(req('GET', '/api/inbox/export?type=chats'));
    const text = await dl.text();
    expect(text).toContain('Cliente uno');
    expect(text).not.toContain('Ajeno');
    expect((await inboxDownload.GET(req('GET', '/api/inbox/export?type=otra'))).status).toBe(400);
  });

  it('un mail que falla queda como fallado y no se repite hasta el turno siguiente', async () => {
    const w = await workspaceWithMember('exp-fail');
    session.user = asOwner(w.owner);
    const created = await inboxRoute.POST(req('POST', '/api/inbox/exports', { kind: 'chats', freq: 'weekly', weekday: 3, time: '10:00', timezone: 'UTC' }));
    const exp = ((await created.json()) as { export: { id: string } }).export;
    await getDb().prepare('UPDATE chat_scheduled_exports SET next_run_at = ? WHERE id = ?').run(new Date(Date.now() - 1000).toISOString(), exp.id);
    mail.fail = true;
    await runDueExports({ limit: 100 });
    const row = (await getDb().prepare('SELECT next_run_at, last_status FROM chat_scheduled_exports WHERE id = ?').get(exp.id)) as { next_run_at: string; last_status: string };
    expect(row.last_status).toBe('failed');
    expect(Date.parse(row.next_run_at)).toBeGreaterThan(Date.now());
  });
});
