import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import type { SessionUser } from '@/lib/session';
import { getDb } from '@/lib/db';
import { createPlan, setPlanFollow } from '@/lib/track-plans';
import { planCreateSchema } from '@/lib/track-planning-schema';
import { createPlanUpdate } from '@/lib/track-plan-updates';
import { saveWorkspaceAppRule } from '@/lib/workspace-apps';
import { addProjectAccess, setGuest, setProjectVisibility } from '@/lib/track-access';
import { createProject } from '@/lib/track-data';
import { createInitiative } from '@/lib/track-initiatives';
import { createInitiativeUpdate } from '@/lib/track-initiative-updates';
import { initiativeCreateSchema } from '@/lib/track-planning-schema';
import { briefUnsubscribeToken } from '@/lib/daily-brief-unsub';
import {
  buildUpdatesEmail,
  sendTrackUpdatesEmails,
  setUpdatesEmail,
  updateExcerpt,
  updatesEmailDue,
  updatesEmailFrequency,
} from '@/lib/track-updates-email';
import { parseUpdatesUnsubscribeToken, updatesUnsubscribeToken } from '@/lib/track-updates-email-unsub';
import { asMember, asOwner, workspaceWithMember } from './access-helpers';

/**
 * Resumen de updates de Track por email: los updates nuevos de lo que la
 * persona sigue, con el acceso de hoy al mandarlo, una vez por día (o los
 * lunes), con la baja de un clic firmada.
 */

const session = vi.hoisted(() => ({ user: null as SessionUser | null }));
vi.mock('@/lib/session', async (orig) => ({ ...((await orig()) as object), getCurrentUser: async () => session.user }));
const mail = vi.hoisted(() => ({ sent: [] as Array<{ to: string; subject: string; text: string; html?: string; headers?: Record<string, string> }>, fail: false }));
vi.mock('@/lib/email', async (orig) => ({
  ...((await orig()) as object),
  sendEmail: async (o: { to: string; subject: string; text: string; html?: string; headers?: Record<string, string> }) => {
    if (mail.fail) return { ok: false };
    mail.sent.push(o);
    return { ok: true };
  },
}));

const route = await import('@/app/api/track-updates-email/route');
const unsub = await import('@/app/api/track-updates-email/unsubscribe/route');

const PRIVATE = 'texto del update que solo ve el workspace';
let day = 0;
/** Un lunes distinto por caso (a las 9 UTC), así un caso no reclama el día de otro. */
const monday = () => new Date(Date.UTC(2027, 0, 4 + 7 * day++, 9));

beforeEach(() => {
  vi.stubEnv('RATE_LIMIT_DISABLED', 'true');
  mail.sent = [];
  mail.fail = false;
});

/** Workspace con un project que el miembro sigue y un update del owner (fechado poco antes de `at`). */
async function setup(label: string, at: Date) {
  const w = await workspaceWithMember(label);
  const scope = { teamId: w.team.id, ownerId: w.owner.id };
  const created = await createPlan(scope, w.owner.id, planCreateSchema.parse({ name: `Launch ${label}` }));
  if (!created.ok) throw new Error(created.error);
  await setPlanFollow(created.plan.id, w.member.id, true);
  // El workspace activo del miembro es este (como después de entrar a él).
  await getDb().prepare('UPDATE users SET active_team_id = ? WHERE id IN (?, ?)').run(w.team.id, w.member.id, w.friend.id);
  const post = async (author: string, body: string) => {
    const u = await createPlanUpdate(created.plan, author, { health: 'at_risk', body });
    await getDb().prepare('UPDATE track_plan_updates SET created_at = ? WHERE id = ?').run(new Date(at.getTime() - 3_600_000).toISOString(), u.id);
    return u;
  };
  await post(w.owner.id, `**Beta** slipped a week. ${PRIVATE}`);
  // Solo estos piden el email (los de otros casos, no).
  await getDb().prepare("UPDATE track_updates_email_prefs SET frequency = 'off'").run();
  return { w, plan: created.plan, post };
}

describe('Track: resumen de updates por email', () => {
  it('le llega al que sigue el project, con el update, el link y la baja de un clic; una vez por día', async () => {
    const at = monday();
    const s = await setup('tue-ok', at);
    await setUpdatesEmail(s.w.member.id, 'daily', 'UTC');
    await setUpdatesEmail(s.w.owner.id, 'daily', 'UTC');
    expect(await sendTrackUpdatesEmails({ now: at })).toBe(1);
    // El owner no recibe su propio update.
    expect(mail.sent.map((m) => m.to)).toEqual([s.w.member.email]);
    const m = mail.sent[0];
    expect(m.subject).toBe('1 new update on what you follow');
    expect(m.text).toContain(`Launch tue-ok · At risk`);
    expect(m.text).toContain('Beta slipped a week.');
    expect(m.text).toContain(`/en/app/track/projects/${s.plan.id}?tab=updates`);
    expect(m.html).not.toContain('**Beta**');
    // Baja de un clic (RFC 8058) con un token propio de este email.
    const headers = m.headers ?? {};
    expect(headers['List-Unsubscribe-Post']).toBe('List-Unsubscribe=One-Click');
    const oneClick = /^<(.+)>$/.exec(headers['List-Unsubscribe'] ?? '')?.[1] ?? '';
    expect(oneClick).toMatch(/\/api\/track-updates-email\/unsubscribe\?t=tu1\./);
    expect(parseUpdatesUnsubscribeToken(new URL(oneClick).searchParams.get('t'))).toEqual({ userId: s.w.member.id });
    expect(m.text).toMatch(/Unsubscribe from this email: \S+\/en\/email\/unsubscribe\?t=tu1\./);

    // El mismo día no sale otra vez; al otro día, solo si hay algo nuevo.
    mail.sent = [];
    expect(await sendTrackUpdatesEmails({ now: new Date(at.getTime() + 3_600_000) })).toBe(0);
    const next = new Date(at.getTime() + 86_400_000);
    expect(await sendTrackUpdatesEmails({ now: next })).toBe(0);
    await s.post(s.w.friend.id, 'Friend update');
    await getDb().prepare('UPDATE track_plan_updates SET created_at = ? WHERE body = ?').run(new Date(next.getTime() + 60_000).toISOString(), 'Friend update');
    expect(await sendTrackUpdatesEmails({ now: new Date(next.getTime() + 2 * 3_600_000) })).toBe(0);
    expect(await sendTrackUpdatesEmails({ now: new Date(next.getTime() + 86_400_000) })).toBe(1);
    expect(mail.sent[0].text).toContain('Friend update');
    expect(mail.sent[0].text).not.toContain('Beta slipped');
  });

  it('no le llega a quien no sigue, a otro workspace, a un invitado, sin Track, sin dos pasos o fuera del equipo', async () => {
    const blocked = async (label: string, restrict: (s: Awaited<ReturnType<typeof setup>>) => Promise<unknown>) => {
      const at = monday();
      const s = await setup(label, at);
      await setUpdatesEmail(s.w.member.id, 'daily', 'UTC');
      await setUpdatesEmail(s.w.stranger.id, 'daily', 'UTC');
      // El de otro workspace con una fila de seguidor que le quedó del project: igual nada.
      await setPlanFollow(s.plan.id, s.w.stranger.id, true);
      await restrict(s);
      expect(await sendTrackUpdatesEmails({ now: at })).toBe(0);
      expect(mail.sent).toEqual([]);
    };
    // El control: con todo en orden, sí sale (solo al miembro; el de otro workspace nunca).
    const at = monday();
    const ctl = await setup('tue-ctl', at);
    await setUpdatesEmail(ctl.w.member.id, 'daily', 'UTC');
    await setUpdatesEmail(ctl.w.stranger.id, 'daily', 'UTC');
    expect(await sendTrackUpdatesEmails({ now: at })).toBe(1);
    expect(mail.sent.map((m) => m.to)).toEqual([ctl.w.member.email]);
    expect(JSON.stringify(mail.sent)).not.toContain(ctl.w.stranger.email);
    mail.sent = [];

    await blocked('tue-unfollow', (s) => setPlanFollow(s.plan.id, s.w.member.id, false));
    await blocked('tue-guest', (s) => getDb().prepare("UPDATE team_members SET role = 'guest' WHERE team_id = ? AND user_id = ?").run(s.w.team.id, s.w.member.id));
    // Invitado de Track (sin planificación), aunque siga el project.
    await blocked('tue-tguest', (s) => setGuest(s.w.team.id, s.w.member.email, [], s.w.owner.id));
    await blocked('tue-app', (s) => saveWorkspaceAppRule(s.w.owner.id, 'track', { mode: 'some', people: [s.w.friend.id], teams: [], denied: [] }, s.w.owner.id));
    await blocked('tue-mfa', (s) => getDb().prepare('UPDATE teams SET require_mfa = 1 WHERE id = ?').run(s.w.team.id));
    await blocked('tue-gone', (s) => getDb().prepare('DELETE FROM team_members WHERE team_id = ? AND user_id = ?').run(s.w.team.id, s.w.member.id));
  });

  it('semanal sale los lunes con la semana; pasar a diario no repite ni pierde; un envío que falla se reintenta', async () => {
    const at = monday();
    const s = await setup('tue-week', at);
    await setUpdatesEmail(s.w.member.id, 'weekly', 'UTC');
    // Martes: no; lunes: sí.
    expect(await sendTrackUpdatesEmails({ now: new Date(at.getTime() - 6 * 86_400_000) })).toBe(0);
    mail.fail = true;
    expect(await sendTrackUpdatesEmails({ now: at })).toBe(0);
    // Falló: el día vuelve a estar libre y la próxima hora sale.
    mail.fail = false;
    expect(await sendTrackUpdatesEmails({ now: new Date(at.getTime() + 3_600_000) })).toBe(1);
    expect(mail.sent[0].subject).toBe('1 new update on what you follow this week');
    // Pasa a diario: lo ya mandado no se repite; lo nuevo, sí.
    await setUpdatesEmail(s.w.member.id, 'daily', 'UTC');
    mail.sent = [];
    const tue = new Date(at.getTime() + 86_400_000);
    await s.post(s.w.friend.id, 'After the weekly');
    await getDb().prepare('UPDATE track_plan_updates SET created_at = ? WHERE body = ?').run(new Date(tue.getTime() - 3_600_000).toISOString(), 'After the weekly');
    expect(await sendTrackUpdatesEmails({ now: tue })).toBe(1);
    expect(mail.sent[0].text).toContain('After the weekly');
    expect(mail.sent[0].text).not.toContain('Beta slipped');
  });

  it('muchos updates: veinte en el email y cuántos más; también los de iniciativas', async () => {
    const at = monday();
    const s = await setup('tue-many', at);
    const scope = { teamId: s.w.team.id, ownerId: s.w.owner.id };
    const initiative = await createInitiative(scope, s.w.owner.id, initiativeCreateSchema.parse({ name: 'Growth tue-many' }));
    await getDb().prepare('INSERT INTO track_initiative_plans (initiative_id, plan_id) VALUES (?, ?)').run(initiative.id, s.plan.id);
    const iu = await createInitiativeUpdate(initiative, s.w.owner.id, { health: 'on_track', body: 'Initiative going well' });
    await getDb().prepare('UPDATE track_initiative_updates SET created_at = ? WHERE id = ?').run(new Date(at.getTime() - 1_800_000).toISOString(), iu.id);
    for (let i = 0; i < 130; i++) {
      await getDb()
        .prepare("INSERT INTO track_plan_updates (id, plan_id, user_id, health, body, meta, created_at) VALUES (?, ?, ?, 'on_track', ?, '{}', ?)")
        .run(crypto.randomUUID(), s.plan.id, s.w.friend.id, `Bulk ${i}`, new Date(at.getTime() - 7_200_000 + i * 1000).toISOString());
    }
    // Y unas cuantas del propio miembro, que no cuentan.
    for (let i = 0; i < 30; i++) {
      await getDb()
        .prepare("INSERT INTO track_plan_updates (id, plan_id, user_id, health, body, meta, created_at) VALUES (?, ?, ?, 'on_track', ?, '{}', ?)")
        .run(crypto.randomUUID(), s.plan.id, s.w.member.id, `Mine ${i}`, new Date(at.getTime() - 600_000 + i * 1000).toISOString());
    }
    await setUpdatesEmail(s.w.member.id, 'daily', 'UTC');
    expect(await sendTrackUpdatesEmails({ now: at })).toBe(1);
    const m = mail.sent[0];
    // 130 + el del owner + el de la iniciativa.
    expect(m.subject).toBe('132 new updates on what you follow');
    expect(m.text).toContain('And 112 more in Track › Updates');
    expect(m.text).toContain('Growth tue-many');
    expect(m.text).not.toContain('Mine ');
  });

  it('semanal que sale más tarde la semana siguiente: nada entre los dos envíos queda afuera', async () => {
    const at = monday();
    const s = await setup('tue-late', at);
    await setUpdatesEmail(s.w.member.id, 'weekly', 'UTC');
    const first = new Date(at.getTime() + 17 * 60_000); // lunes 9:17
    expect(await sendTrackUpdatesEmails({ now: first })).toBe(1);
    await s.post(s.w.friend.id, 'Right after');
    await getDb().prepare('UPDATE track_plan_updates SET created_at = ? WHERE body = ?').run(new Date(first.getTime() + 13 * 60_000).toISOString(), 'Right after');
    mail.sent = [];
    // El lunes siguiente sale a las 10:17 (el tick de las 9 falló o no llegó).
    expect(await sendTrackUpdatesEmails({ now: new Date(first.getTime() + 7 * 86_400_000 + 3_600_000) })).toBe(1);
    expect(mail.sent[0].text).toContain('Right after');
  });

  it('lo de otro workspace no se pierde: espera a que la persona vuelva a ese workspace', async () => {
    const at = monday();
    const s = await setup('tue-ws', at);
    await setUpdatesEmail(s.w.member.id, 'daily', 'UTC');
    expect(await sendTrackUpdatesEmails({ now: at })).toBe(1);
    // Pasa a su workspace propio: el update nuevo del equipo no va en el email de ese día…
    await getDb().prepare('UPDATE users SET active_team_id = NULL WHERE id = ?').run(s.w.member.id);
    const d2 = new Date(at.getTime() + 86_400_000);
    await s.post(s.w.friend.id, 'While away');
    await getDb().prepare('UPDATE track_plan_updates SET created_at = ? WHERE body = ?').run(new Date(d2.getTime() - 3_600_000).toISOString(), 'While away');
    mail.sent = [];
    expect(await sendTrackUpdatesEmails({ now: d2 })).toBe(0);
    // …ni se da por mandado: al volver al equipo, sale.
    await getDb().prepare('UPDATE users SET active_team_id = ? WHERE id = ?').run(s.w.team.id, s.w.member.id);
    expect(await sendTrackUpdatesEmails({ now: new Date(d2.getTime() + 86_400_000) })).toBe(1);
    expect(mail.sent[0].text).toContain('While away');
    expect(mail.sent[0].text).not.toContain('Beta slipped');
  });

  it('un project vinculado a un team privado: solo le llega a quien ve ese team', async () => {
    const at = monday();
    const s = await setup('tue-priv', at);
    const secret = await createProject(s.w.owner.id, s.w.team.id, { name: 'Secret', slug: `sec-${crypto.randomUUID().slice(0, 6)}` });
    await setProjectVisibility(secret.id, 'private', s.w.owner.id);
    await getDb().prepare('INSERT INTO track_plan_teams (plan_id, project_id) VALUES (?, ?)').run(s.plan.id, secret.id);
    // El miembro sigue el project pero no ve el team privado; el amigo, sí.
    await setPlanFollow(s.plan.id, s.w.friend.id, true);
    await addProjectAccess(secret.id, s.w.friend.id, s.w.owner.id);
    await setUpdatesEmail(s.w.member.id, 'daily', 'UTC');
    await setUpdatesEmail(s.w.friend.id, 'daily', 'UTC');
    expect(await sendTrackUpdatesEmails({ now: at })).toBe(1);
    expect(mail.sent.map((m) => m.to)).toEqual([s.w.friend.email]);
    expect(JSON.stringify(mail.sent)).not.toContain(s.w.member.email);
  });

  it('semanal: solo los lunes a la mañana; diario: entre las 8 y las 11 de su zona', () => {
    const mon = new Date('2027-03-01T09:00:00Z');
    const tue = new Date('2027-03-02T09:00:00Z');
    expect(updatesEmailDue('weekly', 'UTC', null, mon)).toBe('2027-03-01');
    expect(updatesEmailDue('weekly', 'UTC', null, tue)).toBeNull();
    expect(updatesEmailDue('daily', 'UTC', null, tue)).toBe('2027-03-02');
    expect(updatesEmailDue('daily', 'UTC', '2027-03-02', tue)).toBeNull();
    expect(updatesEmailDue('daily', 'UTC', null, new Date('2027-03-02T13:00:00Z'))).toBeNull();
    // 09:00 en Buenos Aires = 12:00 UTC.
    expect(updatesEmailDue('daily', 'America/Argentina/Buenos_Aires', null, new Date('2027-03-02T12:00:00Z'))).toBe('2027-03-02');
    expect(updatesEmailDue('off', 'UTC', null, mon)).toBeNull();
  });

  it('el texto del email sale escapado y corto', () => {
    expect(updateExcerpt('# Title\n\n**bold** [link](https://x.test) `code`')).toBe('Title bold link code');
    expect(updateExcerpt('x'.repeat(400))).toHaveLength(240);
    const email = buildUpdatesEmail(
      [
        {
          kind: 'project', id: 'u1', parent_id: 'p1', parent_name: '<img src=x onerror=alert(1)>', parent_icon: null,
          user_id: 'a', user_name: '<b>Ana</b>', user_email: 'a@x.test', health: 'on_track', body: '<script>x</script>', progress: null,
          meta: '{}', created_at: '2027-01-01T00:00:00Z', updated_at: null, comment_count: 0,
        },
      ],
      3,
      'weekly',
      'es',
      'https://zerosoft.test/es/email/unsubscribe?t=tu1.x.y',
    );
    expect(email.subject).toBe('4 updates nuevos en lo que seguís esta semana');
    expect(email.html).not.toMatch(/<img src=x|<script>|<b>Ana/);
    expect(email.html).toContain('&lt;img src=x onerror=alert(1)&gt;');
    expect(email.text).toContain('Y 3 más en Track › Updates');
    expect(email.text).toContain('Darte de baja de este email: https://zerosoft.test/es/email/unsubscribe?t=tu1.x.y');
  });

  it('ajuste y baja: anónimo, otro token, token inválido, miembro y owner', async () => {
    const w = await workspaceWithMember('tue-api');
    const patch = (body: unknown) =>
      route.PATCH(new Request('http://x/api/track-updates-email', { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }));
    // Anónimo.
    session.user = null;
    expect((await route.GET()).status).toBe(401);
    expect((await patch({ frequency: 'daily' })).status).toBe(401);
    // Miembro: lo suyo, aunque esté en un workspace ajeno.
    session.user = asMember(w.owner, w.member);
    expect((await patch({ frequency: 'hourly' })).status).toBe(400);
    expect((await patch({ frequency: 'weekly', timeZone: 'America/Argentina/Buenos_Aires' })).status).toBe(200);
    expect(await updatesEmailFrequency(w.member.id)).toBe('weekly');
    expect(await updatesEmailFrequency(w.owner.id)).toBe('off');
    expect(((await (await route.GET()).json()) as { frequency: string }).frequency).toBe('weekly');
    // Owner: el suyo aparte.
    session.user = asOwner(w.owner);
    expect((await patch({ frequency: 'daily' })).status).toBe(200);
    expect(await updatesEmailFrequency(w.member.id)).toBe('weekly');
    session.user = null;

    // Baja sin sesión: un token de otra baja (el resumen del día) o uno roto no sirven.
    const post = (t: string) => unsub.POST(new NextRequest(`http://x/api/track-updates-email/unsubscribe?t=${encodeURIComponent(t)}`, { method: 'POST' }));
    expect((await post(briefUnsubscribeToken(w.member.id)!)).status).toBe(400);
    expect((await post(`tu1.${Buffer.from(w.member.id).toString('base64url')}.forged`)).status).toBe(400);
    expect(await updatesEmailFrequency(w.member.id)).toBe('weekly');
    expect((await post(updatesUnsubscribeToken(w.member.id)!)).status).toBe(200);
    expect(await updatesEmailFrequency(w.member.id)).toBe('off');
    // Solo la de esa persona.
    expect(await updatesEmailFrequency(w.owner.id)).toBe('daily');
  });
});
