/**
 * Social: reportes de métricas por email. El período que cubre cada envío,
 * quién puede programarlo y para quién, que cada destinatario reciba solo
 * las cuentas que ve, el claim del cron, la vista previa y la baja con el
 * token del email. Datos inventados; el mailer es falso.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { getDb } from '@/lib/db';
import { buildReportEmail, reportPeriod, runSocialReports } from '@/lib/social-reports';
import { parseReportUnsubscribeToken, reportUnsubscribeToken } from '@/lib/social-report-unsub';
import { socialActor } from '@/lib/social';
import enSocial from '@/messages/en/social.json';
import esSocial from '@/messages/es/social.json';
import ptSocial from '@/messages/pt/social.json';
import type { SessionUser } from '@/lib/session';
import { removeMember } from '@/lib/teams';
import { asMember, asOwner, workspaceWithMember } from './access-helpers';

const session = vi.hoisted(() => ({ user: null as SessionUser | null }));
vi.mock('@/lib/session', async (orig) => ({
  ...((await orig()) as object),
  getCurrentUser: async () => session.user,
}));
const mail = vi.hoisted(() => ({ sent: [] as Array<{ to: string; subject: string; text: string; html?: string; headers?: Record<string, string> }> }));
vi.mock('@/lib/email', async (orig) => ({
  ...((await orig()) as object),
  sendEmail: async (o: { to: string; subject: string; text: string; html?: string; headers?: Record<string, string> }) => {
    mail.sent.push(o);
    return { ok: true };
  },
}));

const route = await import('@/app/api/social/reports/route');
const preview = await import('@/app/api/social/reports/preview/route');
const unsubRoute = await import('@/app/api/social/reports/unsubscribe/route');

beforeEach(() => {
  session.user = null;
  mail.sent = [];
});

const req = (method: string, body: unknown, url = 'http://x/api/social/reports') =>
  body === null ? new NextRequest(url, { method }) : new NextRequest(url, { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
const json = async <T,>(res: Response) => (await res.json()) as T;

const DAY = 86_400_000;
const rid = () => crypto.randomUUID();

async function account(ws: string, network: string, name: string, members: string[] = []): Promise<string> {
  const id = rid();
  const now = new Date().toISOString();
  await getDb()
    .prepare('INSERT INTO social_accounts (id, workspace_id, network, external_id, name, followers, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 100, ?, ?)')
    .run(id, ws, network, rid(), name, now, now);
  for (const m of members) await getDb().prepare('INSERT INTO social_account_members (account_id, person_id, created_at) VALUES (?, ?, ?)').run(id, m, now);
  return id;
}

async function published(ws: string, acc: string, at: Date, text: string, impressions: number, engagement: number) {
  const pid = rid();
  const iso = at.toISOString();
  await getDb()
    .prepare(`INSERT INTO social_posts (id, workspace_id, created_by, text, status, published_at, created_at, updated_at) VALUES (?, ?, ?, ?, 'published', ?, ?, ?)`)
    .run(pid, ws, ws, text, iso, iso, iso);
  await getDb()
    .prepare(
      `INSERT INTO social_post_targets (id, post_id, account_id, workspace_id, status, published_at, impressions, reach, engagement, clicks, metrics_at, created_at, updated_at)
       VALUES (?, ?, ?, ?, 'published', ?, ?, ?, ?, 2, ?, ?, ?)`,
    )
    .run(rid(), pid, acc, ws, iso, impressions, impressions, engagement, iso, iso, iso);
}

const input = (recipients: string[], extra: Record<string, unknown> = {}) => ({ frequency: 'weekly', hour: 8, weekday: 1, monthday: 1, timezone: 'UTC', recipients, ...extra });

describe('reportPeriod', () => {
  it('semanal: los 7 días antes del día del envío, en la zona del envío', () => {
    // Lunes 7 de diciembre, 8 de la mañana en UTC.
    expect(reportPeriod('weekly', new Date('2026-12-07T08:00:00Z'), 'UTC')).toEqual({ from: '2026-11-30', to: '2026-12-06' });
    // A las 02:00 UTC en Buenos Aires (UTC-3) todavía es el domingo 6.
    expect(reportPeriod('weekly', new Date('2026-12-07T02:00:00Z'), 'America/Argentina/Buenos_Aires')).toEqual({ from: '2026-11-29', to: '2026-12-05' });
  });

  it('mensual: el mes calendario anterior, también en enero y en meses cortos', () => {
    expect(reportPeriod('monthly', new Date('2026-12-01T08:00:00Z'), 'UTC')).toEqual({ from: '2026-11-01', to: '2026-11-30' });
    expect(reportPeriod('monthly', new Date('2027-01-15T08:00:00Z'), 'UTC')).toEqual({ from: '2026-12-01', to: '2026-12-31' });
    expect(reportPeriod('monthly', new Date('2027-03-01T09:00:00Z'), 'UTC')).toEqual({ from: '2027-02-01', to: '2027-02-28' });
  });

  it('zona inválida: UTC', () => {
    expect(reportPeriod('weekly', new Date('2026-12-07T08:00:00Z'), 'Mars/Base')).toEqual({ from: '2026-11-30', to: '2026-12-06' });
  });
});

describe('mensajes del reporte', () => {
  const keys = (o: unknown, pre = ''): string[] =>
    o && typeof o === 'object' ? Object.entries(o as Record<string, unknown>).flatMap(([k, v]) => keys(v, `${pre}${k}.`)) : [pre.slice(0, -1)];
  it('en, es y pt tienen las mismas claves', () => {
    const en = keys(enSocial.analytics.reports).sort();
    expect(keys(esSocial.analytics.reports).sort()).toEqual(en);
    expect(keys(ptSocial.analytics.reports).sort()).toEqual(en);
  });
});

describe('rutas: quién programa y para quién', () => {
  it('sin sesión: 401', async () => {
    expect((await route.GET()).status).toBe(401);
    expect((await route.POST(req('POST', input(['x'])))).status).toBe(401);
  });

  it('un member lo programa para sí; no para otra persona', async () => {
    const w = await workspaceWithMember('srep-a');
    session.user = asMember(w.owner, w.member);
    const list = await json<{ rows: unknown[]; eligible: Array<{ id: string }>; self: string }>(await route.GET());
    expect(list.self).toBe(w.member.id);
    expect(list.eligible.map((p) => p.id)).toEqual([w.member.id]);
    const bad = await route.POST(req('POST', input([w.friend.id])));
    expect(bad.status).toBe(403);
    expect((await json<{ error: string }>(bad)).error).toBe('recipient_not_allowed');
    const ok = await route.POST(req('POST', input([w.member.id])));
    expect(ok.status).toBe(201);
    const row = await json<{ id: string; recipients: Array<{ id: string }>; canEdit: boolean; nextRunAt: string }>(ok);
    expect(row.recipients.map((r) => r.id)).toEqual([w.member.id]);
    expect(row.canEdit).toBe(true);
    expect(Date.parse(row.nextRunAt)).toBeGreaterThan(Date.now());
  });

  it('el owner elige entre quienes usan Social; un compañero no ve ni toca un envío ajeno', async () => {
    const w = await workspaceWithMember('srep-b');
    session.user = asOwner(w.owner);
    const eligible = (await json<{ eligible: Array<{ id: string }> }>(await route.GET())).eligible.map((p) => p.id);
    expect(eligible).toEqual(expect.arrayContaining([w.owner.id, w.member.id, w.friend.id]));
    // Alguien de otro workspace no.
    expect((await route.POST(req('POST', input([w.stranger.id])))).status).toBe(403);
    const created = await json<{ id: string }>(await route.POST(req('POST', input([w.owner.id, w.member.id]))));

    // member lo recibe: lo ve, pero no lo cambia ni lo borra.
    session.user = asMember(w.owner, w.member);
    const seen = await json<{ rows: Array<{ id: string; canEdit: boolean }> }>(await route.GET());
    expect(seen.rows.map((r) => [r.id, r.canEdit])).toEqual([[created.id, false]]);
    expect((await route.DELETE(req('DELETE', null, `http://x/api/social/reports?id=${created.id}`))).status).toBe(403);

    // friend no lo recibe: no existe para él.
    session.user = asMember(w.owner, w.friend);
    expect((await json<{ rows: unknown[] }>(await route.GET())).rows).toEqual([]);
    expect((await route.PATCH(req('PATCH', input([w.friend.id]), `http://x/api/social/reports?id=${created.id}`))).status).toBe(404);

    // Otro workspace: tampoco.
    session.user = asOwner(w.stranger);
    expect((await route.DELETE(req('DELETE', null, `http://x/api/social/reports?id=${created.id}`))).status).toBe(404);

    // El owner lo cambia a mensual y lo frena.
    session.user = asOwner(w.owner);
    const changed = await json<{ frequency: string; monthday: number }>(
      await route.PATCH(req('PATCH', input([w.owner.id], { frequency: 'monthly', monthday: 15 }), `http://x/api/social/reports?id=${created.id}`)),
    );
    expect(changed).toMatchObject({ frequency: 'monthly', monthday: 15 });
    expect((await route.DELETE(req('DELETE', null, `http://x/api/social/reports?id=${created.id}`))).status).toBe(200);
    expect((await json<{ rows: unknown[] }>(await route.GET())).rows).toEqual([]);
  });

  it('valida la entrada: zona, frecuencia, hora y sin destinatarios', async () => {
    const w = await workspaceWithMember('srep-c');
    session.user = asOwner(w.owner);
    expect((await route.POST(req('POST', input([w.owner.id], { timezone: 'Mars/Base' })))).status).toBe(400);
    expect((await route.POST(req('POST', input([w.owner.id], { frequency: 'daily' })))).status).toBe(400);
    expect((await route.POST(req('POST', input([w.owner.id], { hour: 24 })))).status).toBe(400);
    expect((await route.POST(req('POST', input([])))).status).toBe(400);
  });

  it('a lo sumo 10 por workspace', async () => {
    const w = await workspaceWithMember('srep-d');
    session.user = asOwner(w.owner);
    for (let i = 0; i < 10; i++) expect((await route.POST(req('POST', input([w.owner.id], { hour: i })))).status).toBe(201);
    const res = await route.POST(req('POST', input([w.owner.id])));
    expect(res.status).toBe(409);
    expect((await json<{ error: string }>(res)).error).toBe('too_many');
  });
});

describe('el email y el cron', () => {
  it('cada destinatario recibe solo sus cuentas; claim por fila; baja con el token', async () => {
    const w = await workspaceWithMember('srep-e');
    const now = new Date();
    const li = await account(w.owner.id, 'linkedin', 'Marca LinkedIn', [w.member.id]);
    const fb = await account(w.owner.id, 'facebook', 'Marca Facebook');
    await published(w.owner.id, li, new Date(now.getTime() - 2 * DAY), 'Lanzamiento <b>nuevo</b>', 500, 40);
    await published(w.owner.id, fb, new Date(now.getTime() - 3 * DAY), 'Promo secreta de Facebook', 300, 20);

    session.user = asOwner(w.owner);
    const created = await json<{ id: string }>(await route.POST(req('POST', input([w.owner.id, w.member.id, w.friend.id]))));
    // Vence ahora.
    await getDb().prepare('UPDATE social_report_schedules SET next_run_at = ? WHERE id = ?').run(new Date(now.getTime() - 60_000).toISOString(), created.id);

    // Dos corridas a la vez: sale una sola vez.
    const [a, b] = await Promise.all([runSocialReports({ now }), runSocialReports({ now })]);
    expect(a.runs + b.runs).toBe(1);
    // friend no ve ninguna cuenta: no recibe nada.
    expect(mail.sent.map((m) => m.to).sort()).toEqual([w.owner.email, w.member.email].sort());

    const toOwner = mail.sent.find((m) => m.to === w.owner.email)!;
    const toMember = mail.sent.find((m) => m.to === w.member.email)!;
    expect(toOwner.subject).toBe(enSocial.analytics.reports.email.subject.weekly);
    expect(toOwner.text).toContain('Promo secreta de Facebook');
    expect(toOwner.text).toContain('Impressions: 800');
    // member solo ve LinkedIn.
    expect(toMember.text).toContain('Impressions: 500');
    expect(toMember.text).not.toContain('Promo secreta');
    expect(toMember.html).not.toContain('Promo secreta');
    // El texto del usuario va escapado en el HTML.
    expect(toMember.html).toContain('Lanzamiento &lt;b&gt;nuevo&lt;/b&gt;');
    expect(toMember.headers?.['List-Unsubscribe']).toContain('/api/social/reports/unsubscribe?t=');

    const row = (await getDb().prepare('SELECT next_run_at, last_sent_at, last_error, claimed_until FROM social_report_schedules WHERE id = ?').get(created.id)) as {
      next_run_at: string;
      last_sent_at: string | null;
      last_error: string | null;
      claimed_until: string | null;
    };
    expect(Date.parse(row.next_run_at)).toBeGreaterThan(now.getTime());
    expect(row.last_sent_at).toBe(now.toISOString());
    expect(row.last_error).toBeNull();
    expect(row.claimed_until).toBeNull();

    // La baja de member lo saca del envío; un token de otro envío o alterado no sirve.
    const token = reportUnsubscribeToken(created.id, w.member.id)!;
    expect(parseReportUnsubscribeToken(token)).toEqual({ reportId: created.id, personId: w.member.id });
    expect(parseReportUnsubscribeToken(`${token}x`)).toBeNull();
    expect(parseReportUnsubscribeToken(token.replace('sr1.', 'cd1.'))).toBeNull();
    const bad = await unsubRoute.POST(new NextRequest(`http://x/api/social/reports/unsubscribe?t=${encodeURIComponent(`${token}x`)}`, { method: 'POST' }));
    expect(bad.status).toBe(400);
    const ok = await unsubRoute.POST(new NextRequest(`http://x/api/social/reports/unsubscribe?t=${encodeURIComponent(token)}`, { method: 'POST' }));
    expect(ok.status).toBe(200);
    const left = (await getDb().prepare('SELECT recipients FROM social_report_schedules WHERE id = ?').get(created.id)) as { recipients: string };
    expect(JSON.parse(left.recipients)).toEqual([w.owner.id, w.friend.id]);
  });

  it('si quien lo programó deja el workspace, no sale para nadie y queda el error', async () => {
    const w = await workspaceWithMember('srep-f');
    await account(w.owner.id, 'linkedin', 'Cuenta', [w.member.id]);
    session.user = asMember(w.owner, w.member);
    const created = await json<{ id: string }>(await route.POST(req('POST', input([w.member.id]))));
    await removeMember(w.team.id, w.member.id);
    const now = new Date();
    await getDb().prepare('UPDATE social_report_schedules SET next_run_at = ? WHERE id = ?').run(new Date(now.getTime() - 1000).toISOString(), created.id);
    const out = await runSocialReports({ now });
    expect(out).toMatchObject({ runs: 1, emails: 0, failed: 1 });
    expect(mail.sent).toEqual([]);
    const row = (await getDb().prepare('SELECT last_error FROM social_report_schedules WHERE id = ?').get(created.id)) as { last_error: string };
    expect(row.last_error).toBe('creator_no_access');
  });

  it('el email en español, con el cambio contra el período anterior; sin cuentas no hay email', async () => {
    const w = await workspaceWithMember('srep-g');
    const now = new Date('2026-12-07T08:00:00Z');
    const acc = await account(w.owner.id, 'bluesky', 'Marca Bluesky');
    await published(w.owner.id, acc, new Date('2026-12-02T12:00:00Z'), 'Esta semana', 200, 30);
    await published(w.owner.id, acc, new Date('2026-11-25T12:00:00Z'), 'La anterior', 100, 10);
    const actor = socialActor(asOwner(w.owner));
    const mailEs = await buildReportEmail(actor, { frequency: 'weekly', timezone: 'UTC', locale: 'es', from: 'Ana', now });
    expect(mailEs!.subject).toBe(esSocial.analytics.reports.email.subject.weekly);
    expect(mailEs!.text).toContain('Impresiones: 200 (+100 % contra el período anterior)'.replace(' %', '\u00a0%'));
    expect(mailEs!.text).toContain('Ana');
    expect(mailEs!.html).toContain('data-period="2026-11-30/2026-12-06"');

    const empty = await workspaceWithMember('srep-h');
    expect(await buildReportEmail(socialActor(asOwner(empty.owner)), { frequency: 'weekly', timezone: 'UTC', locale: 'en', from: null, now })).toBeNull();
  });

  it('vista previa: HTML de quien mira, sin scripts; sin cuentas, 404', async () => {
    const w = await workspaceWithMember('srep-i');
    await account(w.owner.id, 'x', 'Marca X');
    session.user = asOwner(w.owner);
    const res = await preview.GET(new NextRequest('http://x/api/social/reports/preview?frequency=monthly&tz=UTC&locale=pt'));
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('text/html');
    expect(res.headers.get('content-security-policy')).toContain("default-src 'none'");
    const html = await res.text();
    expect(html).toContain(ptSocial.analytics.reports.email.subject.monthly);
    expect(html).toContain(ptSocial.analytics.reports.email.whyPreview);
    expect(mail.sent).toEqual([]);

    session.user = asMember(w.owner, w.member);
    expect((await preview.GET(new NextRequest('http://x/api/social/reports/preview'))).status).toBe(404);
    session.user = null;
    expect((await preview.GET(new NextRequest('http://x/api/social/reports/preview'))).status).toBe(401);
  });
});
