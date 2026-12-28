/**
 * CRM Dashboards: envío programado por email. Cuándo sale (zona horaria,
 * semanal, mensual), quién puede programarlo y para quién, que cada
 * destinatario reciba solo sus números, el claim del cron y la baja con el
 * token del email. Datos inventados; el mailer es falso.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { createDeal, createPipeline, createStage, moveDeal, updateStage } from '@/lib/crm';
import { setMemberVisibility } from '@/lib/crm-visibility';
import { getDb } from '@/lib/db';
import { buildDashboardEmail, nextScheduleRun, runDashboardSchedules } from '@/lib/crm-dashboard-schedules';
import enCrm from '@/messages/en/crm.json';
import esCrm from '@/messages/es/crm.json';
import ptCrm from '@/messages/pt/crm.json';
import { parseScheduleUnsubscribeToken, scheduleUnsubscribeToken } from '@/lib/crm-dashboard-unsub';
import type { SessionUser } from '@/lib/session';
import { removeMember } from '@/lib/teams';
import { asMember, asOwner, workspaceWithMember } from './access-helpers';

const session = vi.hoisted(() => ({ user: null as SessionUser | null }));
vi.mock('@/lib/session', async (orig) => ({
  ...((await orig()) as object),
  getCurrentUser: async () => session.user,
}));
vi.mock('next/cache', () => ({ revalidatePath: () => undefined }));
const mail = vi.hoisted(() => ({ sent: [] as Array<{ to: string; subject: string; text: string; html?: string; headers?: Record<string, string> }> }));
vi.mock('@/lib/email', async (orig) => ({
  ...((await orig()) as object),
  sendEmail: async (o: { to: string; subject: string; text: string; html?: string; headers?: Record<string, string> }) => {
    mail.sent.push(o);
    return { ok: true };
  },
}));

const listRoute = await import('@/app/api/crm/dashboards/route');
const dashRoute = await import('@/lib/routes/crm/dashboards/[id]/route');
const schedRoute = await import('@/app/api/crm/dashboards/schedules/route');
const unsubRoute = await import('@/app/api/crm/dashboards/schedules/unsubscribe/route');
const sendRoute = await import('@/app/api/crm/dashboards/send/route');

beforeEach(() => {
  session.user = null;
  mail.sent = [];
});

const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
const send = (method: string, body: unknown, url = 'http://x') =>
  body === null
    ? new NextRequest(url, { method })
    : new NextRequest(url, { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
const json = async <T,>(res: Response) => (await res.json()) as T;

describe('nextScheduleRun', () => {
  const base = { hour: 8, weekday: 1, monthday: 1 };
  it('diario a la hora local de la zona, siempre después de ahora', () => {
    const after = new Date('2026-11-18T15:20:00Z');
    expect(nextScheduleRun({ ...base, frequency: 'daily', timezone: 'UTC' }, after).toISOString()).toBe('2026-11-19T08:00:00.000Z');
    // 8 en Buenos Aires (UTC-3) son las 11 UTC.
    expect(nextScheduleRun({ ...base, frequency: 'daily', timezone: 'America/Argentina/Buenos_Aires' }, after).toISOString()).toBe('2026-11-19T11:00:00.000Z');
    // Justo a la hora: el de hoy ya salió, va el de mañana.
    expect(nextScheduleRun({ ...base, frequency: 'daily', timezone: 'UTC' }, new Date('2026-11-19T08:00:00Z')).toISOString()).toBe('2026-11-20T08:00:00.000Z');
  });

  it('semanal el día elegido y mensual el número de día elegido', () => {
    const after = new Date('2026-11-18T15:00:00Z'); // miércoles
    expect(nextScheduleRun({ ...base, frequency: 'weekly', weekday: 1, timezone: 'UTC' }, after).toISOString()).toBe('2026-11-23T08:00:00.000Z');
    expect(nextScheduleRun({ ...base, frequency: 'monthly', monthday: 1, timezone: 'UTC' }, after).toISOString()).toBe('2026-12-01T08:00:00.000Z');
    expect(nextScheduleRun({ ...base, frequency: 'monthly', monthday: 28, timezone: 'UTC' }, after).toISOString()).toBe('2026-11-28T08:00:00.000Z');
  });

  it('respeta el cambio de horario y cae en UTC con una zona inválida', () => {
    // Nueva York pasa a horario de invierno el 1 de noviembre de 2026: las 8 locales son las 13 UTC.
    expect(nextScheduleRun({ ...base, frequency: 'daily', timezone: 'America/New_York' }, new Date('2026-11-01T00:00:00Z')).toISOString()).toBe('2026-11-01T13:00:00.000Z');
    expect(nextScheduleRun({ ...base, frequency: 'daily', timezone: 'America/New_York' }, new Date('2026-10-30T00:00:00Z')).toISOString()).toBe('2026-10-30T12:00:00.000Z');
    expect(nextScheduleRun({ ...base, frequency: 'daily', timezone: 'Not/AZone' }, new Date('2026-11-18T15:00:00Z')).toISOString()).toBe('2026-11-19T08:00:00.000Z');
  });
});

describe('token de baja', () => {
  it('ida y vuelta; adulterado, de otra baja o incompleto no sirve', () => {
    const tok = scheduleUnsubscribeToken('sched-1', 'person-1')!;
    expect(parseScheduleUnsubscribeToken(tok)).toEqual({ scheduleId: 'sched-1', personId: 'person-1' });
    const [p, a, , sig] = tok.split('.');
    const other = Buffer.from('person-2').toString('base64url');
    expect(parseScheduleUnsubscribeToken(`${p}.${a}.${other}.${sig}`)).toBeNull();
    expect(parseScheduleUnsubscribeToken(tok.replace(/^cd1/, 'db1'))).toBeNull();
    expect(parseScheduleUnsubscribeToken(tok.split('.').slice(0, 3).join('.'))).toBeNull();
    expect(parseScheduleUnsubscribeToken(42)).toBeNull();
  });
});

/** Workspace con alcance "mine": el owner ganó 1000 y member 300. */
async function setup(label: string) {
  const w = await workspaceWithMember(label);
  const ws = w.owner.id;
  await setMemberVisibility(ws, 'mine');
  const p = await createPipeline(ws, 'Sales');
  const open = (await createStage(ws, p.id, { name: 'Qualified', probability: 20 }))!;
  const won = (await createStage(ws, p.id, { name: 'Won', probability: 100 }))!;
  await updateStage(ws, won.id, { isWon: true });
  for (const [ownerId, amount] of [
    [ws, 1000],
    [w.member.id, 300],
  ] as const) {
    const r = await createDeal(ws, { name: `Won ${amount}`, pipelineId: p.id, stageId: open.id, ownerId, amount });
    if (!r.ok) throw new Error('deal');
    await moveDeal(ws, r.deal.id, won.id);
  }
  return { w, ws };
}
type Setup = Awaited<ReturnType<typeof setup>>;
const owner = (s: Setup) => asOwner(s.w.owner);
const member = (s: Setup) => asMember(s.w.owner, s.w.member);
const friend = (s: Setup) => asMember(s.w.owner, s.w.friend);

async function as<T>(user: SessionUser | null, fn: () => Promise<T>): Promise<T> {
  session.user = user;
  return fn();
}

async function makeDashboard(s: Setup, visibility: 'private' | 'everyone') {
  const res = await as(owner(s), () => listRoute.POST(send('POST', { name: 'Weekly numbers', template: 'sales', visibility })));
  expect(res.status).toBe(201);
  return json<{ id: string }>(res);
}

const schedule = (u: SessionUser | null, body: Record<string, unknown>) =>
  as(u, () => schedRoute.POST(send('POST', { frequency: 'daily', hour: 8, timezone: 'UTC', ...body })));
const listSchedules = (u: SessionUser | null, dashboardId: string) =>
  as(u, () => schedRoute.GET(send('GET', null, `http://x/api/crm/dashboards/schedules?dashboardId=${dashboardId}`)));

/** Deja el envío vencido y corre el cron. */
async function runDue(id: string) {
  await getDb().prepare("UPDATE crm_dashboard_schedules SET next_run_at = '2000-01-01T00:00:00.000Z' WHERE id = ?").run(id);
  return runDashboardSchedules({ now: new Date() });
}

describe('quién programa y para quién', () => {
  it('anónimo 401; otro workspace 404', async () => {
    const s = await setup('sched-anon');
    const d = await makeDashboard(s, 'everyone');
    expect((await schedule(null, { dashboardId: d.id, recipients: [s.ws] })).status).toBe(401);
    expect((await listSchedules(null, d.id)).status).toBe(401);
    expect((await as(null, () => schedRoute.DELETE(send('DELETE', null, 'http://x?id=x')))).status).toBe(401);
    expect((await schedule(asOwner(s.w.stranger), { dashboardId: d.id, recipients: [s.w.stranger.id] })).status).toBe(404);
    expect((await listSchedules(asOwner(s.w.stranger), d.id)).status).toBe(404);
  });

  it('solo personas que ven el dashboard; quien solo mira lo programa para sí', async () => {
    const s = await setup('sched-who');
    const priv = await makeDashboard(s, 'private');
    // Privado: member no lo ve, así que no es destinatario posible.
    const list = await json<{ eligible: Array<{ id: string }> }>(await listSchedules(owner(s), priv.id));
    expect(list.eligible.map((p) => p.id)).toEqual([s.ws]);
    const bad = await schedule(owner(s), { dashboardId: priv.id, recipients: [s.w.member.id] });
    expect(bad.status).toBe(400);
    expect((await json<{ error: string }>(bad)).error).toBe('recipient_not_allowed');

    // Para todos y solo mirar: member lo programa para sí, no para otro.
    const d = await makeDashboard(s, 'everyone');
    await as(owner(s), () => dashRoute.PATCH(send('PATCH', { access: 'view' }), ctx(d.id)));
    expect((await schedule(member(s), { dashboardId: d.id, recipients: [s.w.friend.id] })).status).toBe(403);
    expect((await schedule(member(s), { dashboardId: d.id, recipients: [s.w.member.id] })).status).toBe(201);
    // Zona inválida.
    expect((await schedule(owner(s), { dashboardId: d.id, recipients: [s.ws], timezone: 'Not/AZone' })).status).toBe(400);
  });

  it('cada uno ve los envíos que creó o le llegan; frena el suyo, no el ajeno', async () => {
    const s = await setup('sched-list');
    const d = await makeDashboard(s, 'everyone');
    const forFriend = await json<{ id: string }>(await schedule(owner(s), { dashboardId: d.id, recipients: [s.ws, s.w.friend.id] }));
    const own = await json<{ id: string }>(await schedule(member(s), { dashboardId: d.id, recipients: [s.w.member.id] }));
    const rows = async (u: SessionUser) => (await json<{ rows: Array<{ id: string }> }>(await listSchedules(u, d.id))).rows.map((r) => r.id);
    expect(await rows(owner(s))).toEqual([forFriend.id, own.id]);
    expect(await rows(member(s))).toEqual([own.id]);
    expect(await rows(friend(s))).toEqual([forFriend.id]);

    const del = (u: SessionUser, id: string) => as(u, () => schedRoute.DELETE(send('DELETE', null, `http://x?id=${id}`)));
    expect((await del(friend(s), forFriend.id)).status).toBe(403);
    expect((await del(asOwner(s.w.stranger), forFriend.id)).status).toBe(404);
    expect((await del(member(s), own.id)).status).toBe(204);
    // El owner (que lo administra) frena el de otro.
    expect((await del(owner(s), forFriend.id)).status).toBe(204);
    expect(await rows(owner(s))).toEqual([]);
  });

  it('cambiar un envío: cuándo sale, a quién y la nota; con las mismas reglas que el alta', async () => {
    const s = await setup('sched-edit');
    const d = await makeDashboard(s, 'everyone');
    const forFriend = await json<{ id: string }>(await schedule(owner(s), { dashboardId: d.id, recipients: [s.ws, s.w.friend.id] }));
    const own = await json<{ id: string }>(await schedule(member(s), { dashboardId: d.id, recipients: [s.w.member.id] }));
    const patch = (u: SessionUser | null, id: string, body: Record<string, unknown>) =>
      as(u, () => schedRoute.PATCH(send('PATCH', { frequency: 'daily', hour: 8, timezone: 'UTC', ...body }, `http://x?id=${id}`)));

    const res = await patch(owner(s), forFriend.id, { frequency: 'monthly', monthday: 15, hour: 9, recipients: [s.w.friend.id], note: 'Hi' });
    expect(res.status).toBe(200);
    const row = await json<{ frequency: string; monthday: number; hour: number; note: string; nextRunAt: string; recipients: Array<{ id: string }> }>(res);
    expect(row).toMatchObject({ frequency: 'monthly', monthday: 15, hour: 9, note: 'Hi' });
    expect(row.recipients.map((p) => p.id)).toEqual([s.w.friend.id]);
    expect(new Date(row.nextRunAt).getUTCDate()).toBe(15);
    expect(new Date(row.nextRunAt).getUTCHours()).toBe(9);

    // Sin sesión 401; otro workspace 404; quien lo recibe pero no lo creó 403; id que no existe 404.
    expect((await patch(null, forFriend.id, { recipients: [s.ws] })).status).toBe(401);
    expect((await patch(asOwner(s.w.stranger), forFriend.id, { recipients: [s.w.stranger.id] })).status).toBe(404);
    expect((await patch(friend(s), forFriend.id, { recipients: [s.w.friend.id] })).status).toBe(403);
    expect((await patch(owner(s), 'nope', { recipients: [s.ws] })).status).toBe(404);
    // Sin destinatarios o con una zona inválida, 400.
    expect((await patch(owner(s), forFriend.id, { recipients: [] })).status).toBe(400);
    expect((await patch(owner(s), forFriend.id, { recipients: [s.ws], timezone: 'Not/AZone' })).status).toBe(400);

    // Quien solo mira cambia el suyo, pero sigue siendo solo para sí.
    await as(owner(s), () => dashRoute.PATCH(send('PATCH', { access: 'view' }), ctx(d.id)));
    expect((await patch(member(s), own.id, { recipients: [s.w.member.id, s.w.friend.id] })).status).toBe(403);
    expect((await patch(member(s), own.id, { frequency: 'weekly', weekday: 5, recipients: [s.w.member.id] })).status).toBe(200);
  });
});

describe('el envío', () => {
  it('cada destinatario recibe sus números, con su link de baja; el cron no lo manda dos veces', async () => {
    const s = await setup('sched-send');
    const d = await makeDashboard(s, 'everyone');
    const sch = await json<{ id: string }>(await schedule(owner(s), { dashboardId: d.id, recipients: [s.ws, s.w.member.id], note: 'Monday check' }));
    const out = await runDue(sch.id);
    expect(out).toMatchObject({ runs: 1, emails: 2, failed: 0 });
    const to = (u: { email: string | null }) => mail.sent.find((m) => m.to === u.email)!;
    const mine = to(s.w.owner);
    const theirs = to(s.w.member);
    expect(mine.subject).toContain('Weekly numbers');
    expect(mine.text).toContain('$1,300');
    // member tiene alcance "mine": solo lo suyo, nunca los números del owner.
    expect(theirs.text).toContain('$300');
    expect(theirs.text).not.toContain('1,300');
    expect(theirs.text).not.toContain('1,000');
    expect(theirs.text).toContain('Monday check');
    expect(theirs.html).not.toContain('<script');
    expect(theirs.headers?.['List-Unsubscribe-Post']).toBe('List-Unsubscribe=One-Click');
    // El link de baja es de esa persona y ese envío.
    const link = /\/email\/unsubscribe\?t=([^\s]+)/.exec(theirs.text)?.[1];
    expect(parseScheduleUnsubscribeToken(decodeURIComponent(link ?? ''))).toEqual({ scheduleId: sch.id, personId: s.w.member.id });

    // Otra corrida al mismo tiempo: ya no está vencido.
    mail.sent = [];
    expect(await runDashboardSchedules({ now: new Date() })).toMatchObject({ emails: 0 });
    const row = (await getDb().prepare('SELECT next_run_at, last_sent_at FROM crm_dashboard_schedules WHERE id = ?').get(sch.id)) as { next_run_at: string; last_sent_at: string };
    expect(new Date(row.next_run_at).getTime()).toBeGreaterThan(Date.now());
    expect(row.last_sent_at).not.toBeNull();
  });

  it('los títulos y textos de cada tile salen traducidos en en, es y pt, nunca como claves', async () => {
    const s = await setup('sched-i18n');
    const d = await makeDashboard(s, 'everyone');
    const catalogs = { en: enCrm, es: esCrm, pt: ptCrm } as const;
    for (const locale of ['en', 'es', 'pt'] as const) {
      const person = { id: s.ws, email: s.w.owner.email, name: 'Owner', locale, time_zone: 'UTC' };
      const mail = await buildDashboardEmail(s.ws, d.id, person, { frequency: 'weekly', from: 'Owner' });
      expect(mail).not.toBeNull();
      // Ninguna clave de mensaje cruda (crm.dash.reports.<key>.name, dash.tile.noData...).
      expect(mail!.text).not.toMatch(/\b(crm\.)?dash(boards)?\.[a-z_]+\./i);
      expect(mail!.html).not.toMatch(/\b(crm\.)?dash(boards)?\.[a-z_]+\./i);
      // El primer tile de la plantilla de ventas, con el nombre del catálogo del idioma.
      expect(mail!.text).toContain(catalogs[locale].dash.reports.revenue_won_kpi.name);
    }
  });

  it('quien ya no ve el dashboard o dejó el workspace no recibe nada; si el creador lo pierde, no sale', async () => {
    const s = await setup('sched-lost');
    const d = await makeDashboard(s, 'everyone');
    const sch = await json<{ id: string }>(await schedule(owner(s), { dashboardId: d.id, recipients: [s.ws, s.w.member.id, s.w.friend.id] }));
    await removeMember(s.w.team.id, s.w.friend.id);
    await runDue(sch.id);
    expect(mail.sent.map((m) => m.to).sort()).toEqual([s.w.member.email, s.w.owner.email].sort());

    // Privado: solo lo ve el owner.
    mail.sent = [];
    await as(owner(s), () => dashRoute.PATCH(send('PATCH', { visibility: 'private' }), ctx(d.id)));
    await runDue(sch.id);
    expect(mail.sent.map((m) => m.to)).toEqual([s.w.owner.email]);

    // Uno que creó member en un dashboard que ya no ve: no sale para nadie.
    await as(owner(s), () => dashRoute.PATCH(send('PATCH', { visibility: 'everyone' }), ctx(d.id)));
    const byMember = await json<{ id: string }>(await schedule(member(s), { dashboardId: d.id, recipients: [s.w.member.id] }));
    await as(owner(s), () => dashRoute.PATCH(send('PATCH', { visibility: 'private' }), ctx(d.id)));
    mail.sent = [];
    await getDb().prepare("UPDATE crm_dashboard_schedules SET next_run_at = '2099-01-01T00:00:00.000Z' WHERE id = ?").run(sch.id);
    const out = await runDue(byMember.id);
    expect(out).toMatchObject({ emails: 0, failed: 1 });
    expect(mail.sent).toEqual([]);
  });

  it('borrar el dashboard borra sus envíos', async () => {
    const s = await setup('sched-del');
    const d = await makeDashboard(s, 'everyone');
    await schedule(owner(s), { dashboardId: d.id, recipients: [s.ws] });
    expect((await as(owner(s), () => dashRoute.DELETE(send('DELETE', null), ctx(d.id)))).status).toBe(204);
    const n = (await getDb().prepare('SELECT COUNT(*) AS n FROM crm_dashboard_schedules WHERE dashboard_id = ?').get(d.id)) as { n: number };
    expect(Number(n.n)).toBe(0);
  });
});

describe('baja con el token del email', () => {
  it('saca solo a esa persona; sin nadie, el envío se borra; un token falso no sirve', async () => {
    const s = await setup('sched-unsub');
    const d = await makeDashboard(s, 'everyone');
    const sch = await json<{ id: string }>(await schedule(owner(s), { dashboardId: d.id, recipients: [s.ws, s.w.member.id] }));
    const post = (token: string) => unsubRoute.POST(send('POST', { token }, 'http://x/api/crm/dashboards/schedules/unsubscribe'));
    expect((await post('cd1.x.y.z')).status).toBe(400);

    expect((await post(scheduleUnsubscribeToken(sch.id, s.w.member.id)!)).status).toBe(200);
    const row = (await getDb().prepare('SELECT recipients FROM crm_dashboard_schedules WHERE id = ?').get(sch.id)) as { recipients: string };
    expect(JSON.parse(row.recipients)).toEqual([s.ws]);
    // Repetirla no falla.
    expect((await post(scheduleUnsubscribeToken(sch.id, s.w.member.id)!)).status).toBe(200);

    // Clic único (RFC 8058): el token viene en la URL.
    const oneClick = await unsubRoute.POST(send('POST', null, `http://x/api/crm/dashboards/schedules/unsubscribe?t=${encodeURIComponent(scheduleUnsubscribeToken(sch.id, s.ws)!)}`));
    expect(oneClick.status).toBe(200);
    expect(await getDb().prepare('SELECT 1 AS x FROM crm_dashboard_schedules WHERE id = ?').get(sch.id)).toBeUndefined();
  });
});

describe('mandar ahora, una vez', () => {
  const sendNow = (u: SessionUser | null, body: Record<string, unknown>) => as(u, () => sendRoute.POST(send('POST', body)));

  it('sale en el momento a cada destinatario con sus números, sin baja y sin quedar programado', async () => {
    const s = await setup('once-send');
    const d = await makeDashboard(s, 'everyone');
    const res = await sendNow(owner(s), { dashboardId: d.id, recipients: [s.ws, s.w.member.id], note: 'For the board meeting' });
    expect(res.status).toBe(200);
    expect(await json(res)).toEqual({ sent: 2, recipients: 2 });
    const theirs = mail.sent.find((m) => m.to === s.w.member.email)!;
    expect(theirs.subject).toContain('Weekly numbers');
    // member tiene alcance "mine": solo lo suyo.
    expect(theirs.text).toContain('$300');
    expect(theirs.text).not.toContain('1,300');
    expect(theirs.text).toContain('For the board meeting');
    expect(theirs.text).toContain('as of today');
    expect(theirs.text).toContain('It is sent once');
    expect(theirs.text).not.toContain('/email/unsubscribe');
    expect(theirs.headers?.['List-Unsubscribe']).toBeUndefined();
    const rows = (await getDb().prepare('SELECT COUNT(*) AS n FROM crm_dashboard_schedules WHERE dashboard_id = ?').get(d.id)) as { n: number };
    expect(Number(rows.n)).toBe(0);
  });

  it('las mismas reglas que un envío programado: quién manda y a quién', async () => {
    const s = await setup('once-who');
    const d = await makeDashboard(s, 'everyone');
    expect((await sendNow(null, { dashboardId: d.id, recipients: [s.ws] })).status).toBe(401);
    expect((await sendNow(asOwner(s.w.stranger), { dashboardId: d.id, recipients: [s.w.stranger.id] })).status).toBe(404);
    expect((await sendNow(owner(s), { dashboardId: d.id, recipients: [] })).status).toBe(400);
    const priv = await makeDashboard(s, 'private');
    const bad = await sendNow(owner(s), { dashboardId: priv.id, recipients: [s.w.member.id] });
    expect(bad.status).toBe(400);
    expect((await json<{ error: string }>(bad)).error).toBe('recipient_not_allowed');
    // Solo mirar: se lo manda a sí, no a otro.
    await as(owner(s), () => dashRoute.PATCH(send('PATCH', { access: 'view' }), ctx(d.id)));
    expect((await sendNow(member(s), { dashboardId: d.id, recipients: [s.w.friend.id] })).status).toBe(403);
    mail.sent = [];
    expect((await sendNow(member(s), { dashboardId: d.id, recipients: [s.w.member.id] })).status).toBe(200);
    expect(mail.sent.map((m) => m.to)).toEqual([s.w.member.email]);
  });

  it('el texto del envío único sale en es y pt', async () => {
    const s = await setup('once-i18n');
    const d = await makeDashboard(s, 'everyone');
    for (const [locale, intro, once] of [
      ['es', 'a hoy', 'Sale una sola vez'],
      ['pt', 'até hoje', 'uma vez só'],
    ] as const) {
      const mailOut = await buildDashboardEmail(s.ws, d.id, { id: s.ws, email: 'x@example.test', name: 'X', locale, time_zone: 'UTC' }, { frequency: 'once', from: 'Ana' });
      expect(mailOut?.text).toContain(intro);
      expect(mailOut?.text).toContain(once);
    }
  });
});
