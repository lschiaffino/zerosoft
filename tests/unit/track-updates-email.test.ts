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
import { addMember } from '@/lib/teams';
import { createInitiative } from '@/lib/track-initiatives';
import { createInitiativeUpdate } from '@/lib/track-initiative-updates';
import { initiativeCreateSchema } from '@/lib/track-planning-schema';
import { briefUnsubscribeToken } from '@/lib/daily-brief-unsub';
import {
  buildUpdatesEmail,
  pulseDefault,
  sendTrackUpdatesEmails,
  setPulseDefault,
  setUpdatesEmail,
  updateExcerpt,
  unsubscribeUpdatesEmail,
  updatesEmailDue,
  updatesEmailFrequency,
  updatesPrefs,
} from '@/lib/track-updates-email';
import { listVisibleNotifications } from '@/lib/notification-access';
import { listInboxNotifications } from '@/lib/notification-inbox';
import { parseInboxFilter } from '@/lib/notification-inbox-filter';
import { inboxPanelTarget } from '@/lib/track-inbox-panel';
import { parseUpdatesUnsubscribeToken, updatesUnsubscribeToken } from '@/lib/track-updates-email-unsub';
import { asMember, asOwner, workspaceWithMember } from './access-helpers';

/**
 * Resumen de updates de Track por email: los updates nuevos de lo que la
 * persona sigue, con el acceso de hoy al mandarlo, una vez por día (o los
 * lunes), con la baja de un clic firmada.
 */

const session = vi.hoisted(() => ({ user: null as SessionUser | null }));
vi.mock('@/lib/session', async (orig) => ({ ...((await orig()) as object), getCurrentUser: async () => session.user }));
type Sent = { to: string; subject: string; text: string; html?: string; headers?: Record<string, string>; idempotencyKey?: string };
const mail = vi.hoisted(() => ({ sent: [] as Sent[], keys: [] as string[], fail: false, conflict: false, inProgress: false, hang: false }));
vi.mock('@/lib/email', async (orig) => ({
  ...((await orig()) as object),
  sendEmail: async (o: Sent) => {
    mail.keys.push(o.idempotencyKey ?? '');
    // Un proceso que se corta mientras manda: nunca vuelve.
    if (mail.hang) return new Promise(() => undefined);
    // Resend ya recibió un envío con esta clave.
    if (mail.conflict) return { ok: false, status: 409, error: 'Same idempotency key used with a different request payload.', code: 'idempotency_conflict', retryable: false };
    // El primero con esta clave todavía se está procesando.
    if (mail.inProgress) return { ok: false, status: 409, error: 'Same idempotency key used while original request is still in progress.', code: 'idempotency_in_progress', retryable: true };
    if (mail.fail) return { ok: false, code: 'provider', retryable: true };
    mail.sent.push(o);
    return { ok: true };
  },
}));

const route = await import('@/app/api/track-updates-email/route');
const unsub = await import('@/app/api/track-updates-email/unsubscribe/route');
const defaultRoute = await import('@/app/api/track/pulse-default/route');

const PRIVATE = 'texto del update que solo ve el workspace';
let day = 0;
/** Un lunes distinto por caso (a las 9 UTC), así un caso no reclama el día de otro. */
const monday = () => new Date(Date.UTC(2027, 0, 4 + 7 * day++, 9));

beforeEach(() => {
  vi.stubEnv('RATE_LIMIT_DISABLED', 'true');
  mail.sent = [];
  mail.keys = [];
  mail.fail = false;
  mail.conflict = false;
  mail.inProgress = false;
  mail.hang = false;
});

/** Fecha la creación de un update (los de prueba se crean "ahora"). */
async function dateUpdate(body: string, at: Date) {
  await getDb().prepare('UPDATE track_plan_updates SET created_at = ? WHERE body = ?').run(at.toISOString(), body);
}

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
    // Falló: queda pendiente y la próxima hora sale.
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

  it('un envío que falla o se corta se retoma con la misma ventana y la misma clave; uno que Resend ya recibió no se repite', async () => {
    const at = monday();
    const s = await setup('tue-crash', at);
    await setUpdatesEmail(s.w.member.id, 'daily', 'UTC');
    // Falla: la ventana queda pendiente, con su clave.
    mail.fail = true;
    expect(await sendTrackUpdatesEmails({ now: at })).toBe(0);
    const failedKey = mail.keys[0];
    expect(failedKey).toMatch(/^track-updates\//);
    // Llega otro update; el reintento manda la misma ventana (misma clave) y el nuevo va en el próximo.
    mail.fail = false;
    await s.post(s.w.friend.id, 'Between tries');
    await dateUpdate('Between tries', new Date(at.getTime() + 600_000));
    expect(await sendTrackUpdatesEmails({ now: new Date(at.getTime() + 3_600_000) })).toBe(1);
    expect(mail.keys[1]).toBe(failedKey);
    expect(mail.sent[0].text).toContain('Beta slipped');
    expect(mail.sent[0].text).not.toContain('Between tries');

    // Al otro día el proceso se corta mientras manda (nunca vuelve).
    mail.sent = [];
    mail.keys = [];
    const d2 = new Date(at.getTime() + 86_400_000);
    mail.hang = true;
    void sendTrackUpdatesEmails({ now: d2 });
    await vi.waitFor(() => expect(mail.keys).toHaveLength(1));
    mail.hang = false;
    const cutKey = mail.keys[0];
    // Cinco minutos después todavía cuenta como "mandándose": nadie lo toca.
    expect(await sendTrackUpdatesEmails({ now: new Date(d2.getTime() + 5 * 60_000) })).toBe(0);
    expect(mail.keys).toHaveLength(1);
    // En el tick siguiente se retoma con la misma clave (si el primero salió, Resend no lo repite), y no se pierde.
    expect(await sendTrackUpdatesEmails({ now: new Date(d2.getTime() + 3_600_000) })).toBe(1);
    expect(mail.keys[1]).toBe(cutKey);
    expect(mail.sent[0].text).toContain('Between tries');
    expect(mail.sent[0].text).not.toContain('Beta slipped');

    // Resend ya lo había recibido (409): la ventana avanza y no se reintenta.
    mail.sent = [];
    mail.keys = [];
    const d3 = new Date(at.getTime() + 2 * 86_400_000);
    await s.post(s.w.friend.id, 'Third day');
    await dateUpdate('Third day', new Date(d3.getTime() - 3_600_000));
    mail.conflict = true;
    expect(await sendTrackUpdatesEmails({ now: d3 })).toBe(1);
    mail.conflict = false;
    expect(await sendTrackUpdatesEmails({ now: new Date(d3.getTime() + 3_600_000) })).toBe(0);
    expect(await sendTrackUpdatesEmails({ now: new Date(d3.getTime() + 86_400_000) })).toBe(0);
    expect(mail.keys).toHaveLength(1);
  });

  it('el semanal que falla y se reintenta fuera de hora no sale otra vez al día siguiente', async () => {
    const at = monday();
    const s = await setup('tue-wretry', at);
    await setUpdatesEmail(s.w.member.id, 'weekly', 'UTC');
    // Lunes 11:00: falla. 12:00 (ya fuera de hora): el reintento sale.
    const eleven = new Date(at.getTime() + 2 * 3_600_000);
    mail.fail = true;
    expect(await sendTrackUpdatesEmails({ now: eleven })).toBe(0);
    mail.fail = false;
    expect(await sendTrackUpdatesEmails({ now: new Date(eleven.getTime() + 3_600_000) })).toBe(1);
    // Martes a la mañana, con algo nuevo: la semana ya tuvo su email.
    await s.post(s.w.friend.id, 'Tuesday news');
    await dateUpdate('Tuesday news', new Date(at.getTime() + 86_400_000 - 3_600_000));
    expect(await sendTrackUpdatesEmails({ now: new Date(at.getTime() + 86_400_000) })).toBe(0);
    expect(mail.sent).toHaveLength(1);
  });

  it('dos ticks a la vez mandan un solo email; un 409 de un envío que sigue en curso no da la ventana por mandada', async () => {
    const at = monday();
    const s = await setup('tue-race', at);
    await setUpdatesEmail(s.w.member.id, 'daily', 'UTC');
    const [a, b] = await Promise.all([sendTrackUpdatesEmails({ now: at }), sendTrackUpdatesEmails({ now: at })]);
    expect(a + b).toBe(1);
    expect(mail.sent).toHaveLength(1);

    const d2 = new Date(at.getTime() + 86_400_000);
    await s.post(s.w.friend.id, 'Second day');
    await dateUpdate('Second day', new Date(d2.getTime() - 3_600_000));
    mail.sent = [];
    mail.keys = [];
    mail.inProgress = true;
    expect(await sendTrackUpdatesEmails({ now: d2 })).toBe(0);
    mail.inProgress = false;
    expect(await sendTrackUpdatesEmails({ now: new Date(d2.getTime() + 3_600_000) })).toBe(1);
    expect(mail.keys).toEqual([mail.keys[0], mail.keys[0]]);
    expect(mail.sent[0].text).toContain('Second day');
  });

  it('un pendiente de más de 23 horas (su clave ya venció) no se reintenta igual: sale todo desde lo último mandado', async () => {
    const at = monday();
    const s = await setup('tue-expire', at);
    await setUpdatesEmail(s.w.member.id, 'daily', 'UTC');
    // Falla todo el día (Resend caído).
    mail.fail = true;
    for (let h = 0; h < 3; h++) await sendTrackUpdatesEmails({ now: new Date(at.getTime() + h * 3_600_000) });
    const firstKey = mail.keys[0];
    mail.fail = false;
    // Al otro día, más de 23 horas después del primer intento: una ventana nueva, con lo viejo y lo nuevo.
    const d2 = new Date(at.getTime() + 86_400_000 + 30 * 60_000);
    await s.post(s.w.friend.id, 'Next morning');
    await dateUpdate('Next morning', new Date(d2.getTime() - 3_600_000));
    mail.keys = [];
    expect(await sendTrackUpdatesEmails({ now: d2 })).toBe(1);
    expect(mail.keys[0]).not.toBe(firstKey);
    expect(mail.sent[0].text).toContain('Beta slipped');
    expect(mail.sent[0].text).toContain('Next morning');
  });

  it('prenderlo de nuevo después de meses no manda todo lo de la pausa', async () => {
    const at = monday();
    const s = await setup('tue-pause', at);
    await setUpdatesEmail(s.w.member.id, 'daily', 'UTC', new Date(at.getTime() - 86_400_000));
    expect(await sendTrackUpdatesEmails({ now: at })).toBe(1);
    await setUpdatesEmail(s.w.member.id, 'off', 'UTC', new Date(at.getTime() + 3_600_000));
    const later = new Date(at.getTime() + 91 * 86_400_000);
    await s.post(s.w.friend.id, 'During the pause');
    await dateUpdate('During the pause', new Date(at.getTime() + 30 * 86_400_000));
    await s.post(s.w.friend.id, 'Just before');
    await dateUpdate('Just before', new Date(later.getTime() - 2 * 3_600_000));
    await setUpdatesEmail(s.w.member.id, 'daily', 'UTC', new Date(later.getTime() - 3_600_000));
    mail.sent = [];
    expect(await sendTrackUpdatesEmails({ now: later })).toBe(1);
    expect(mail.sent[0].text).toContain('Just before');
    expect(mail.sent[0].text).not.toContain('During the pause');
  });

  it('otro workspace tiene su ventana desde que se prendió: al volver, sale todo lo de ahí, no solo el último día', async () => {
    const at = monday();
    const a = await setup('tue-wsa', at);
    const b = await setup('tue-wsb', at);
    // El miembro de A también es miembro de B y sigue su project; está en A.
    await addMember(b.w.team.id, a.w.member.id, 'member');
    await setPlanFollow(b.plan.id, a.w.member.id, true);
    await getDb().prepare('UPDATE users SET active_team_id = ? WHERE id = ?').run(a.w.team.id, a.w.member.id);
    await setUpdatesEmail(a.w.member.id, 'daily', 'UTC');
    expect(await sendTrackUpdatesEmails({ now: at })).toBe(1);
    expect(mail.sent[0].text).toContain('Launch tue-wsa');
    expect(mail.sent[0].text).not.toContain('Launch tue-wsb');
    await b.post(b.w.friend.id, 'Early in B');
    await dateUpdate('Early in B', new Date(at.getTime() + 2 * 86_400_000));
    // Diez días después vuelve a B.
    await getDb().prepare('UPDATE users SET active_team_id = ? WHERE id = ?').run(b.w.team.id, a.w.member.id);
    mail.sent = [];
    expect(await sendTrackUpdatesEmails({ now: new Date(at.getTime() + 10 * 86_400_000) })).toBe(1);
    expect(mail.sent[0].text).toContain('Early in B');
    expect(mail.sent[0].text).not.toContain('Launch tue-wsa');
  });

  it('semanal: los lunes a la mañana (o después, si el del lunes no salió); diario: entre las 8 y las 11 de su zona', () => {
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
    // El del lunes no salió: la mañana siguiente (o cualquiera de esa semana), si ya le había llegado antes y no lo
    // cambió esta semana.
    const before = '2027-02-01T00:00:00Z';
    expect(updatesEmailDue('weekly', 'UTC', '2027-02-22', tue, before)).toBe('2027-03-02');
    expect(updatesEmailDue('weekly', 'UTC', '2027-02-22', new Date('2027-03-07T09:00:00Z'), before)).toBe('2027-03-07');
    expect(updatesEmailDue('weekly', 'UTC', '2027-03-01', tue, before)).toBeNull();
    expect(updatesEmailDue('weekly', 'UTC', null, tue, before)).toBeNull();
    expect(updatesEmailDue('weekly', 'UTC', '2027-02-22', tue, '2027-03-02T08:00:00Z')).toBeNull();
  });

  it('el texto del email sale escapado y corto', () => {
    expect(updateExcerpt('# Title\n\n**bold** [link](https://x.test) `code`')).toBe('Title bold link code');
    expect(updateExcerpt('x'.repeat(400))).toHaveLength(240);
    const email = buildUpdatesEmail(
      [
        {
          kind: 'project', id: 'u1', parent_id: 'p1', parent_name: '<img src=x onerror=alert(1)>', parent_icon: null,
          user_id: 'a', user_name: '<b>Ana</b>', user_email: 'a@x.test', health: 'on_track', body: '<script>x</script>', progress: null,
          meta: '{}', created_at: '2027-01-01T00:00:00Z', updated_at: null, comment_count: 0, reaction_count: 0, reactions: [],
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
    // Quien nunca eligió sigue lo del workspace.
    expect(await updatesEmailFrequency(w.owner.id)).toBe('default');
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
    // La baja apaga el email; el aviso en la bandeja sigue.
    expect(await updatesPrefs(w.member.id)).toEqual({ frequency: 'weekly', inbox: true, email: false, saved: true });
    // Solo la de esa persona.
    expect(await updatesPrefs(w.owner.id)).toEqual({ frequency: 'daily', inbox: true, email: true, saved: true });
  });

  it('por dónde llega: se elige con la frecuencia y un valor que no es sí o no se rechaza', async () => {
    const w = await workspaceWithMember('tue-channels');
    const patch = (body: unknown) =>
      route.PATCH(new Request('http://x/api/track-updates-email', { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }));
    session.user = asMember(w.owner, w.member);
    expect((await patch({ frequency: 'daily', inbox: 'yes' })).status).toBe(400);
    expect((await patch({ frequency: 'daily', email: 1 })).status).toBe(400);
    const res = await patch({ frequency: 'daily', inbox: true, email: false });
    expect(await res.json()).toEqual({ frequency: 'daily', inbox: true, email: false });
    // Sin los dos, queda lo que tenía.
    expect(await (await patch({ frequency: 'weekly' })).json()).toEqual({ frequency: 'weekly', inbox: true, email: false });
    expect(await (await route.GET()).json()).toEqual({ frequency: 'weekly', inbox: true, email: false });
    session.user = null;
  });
});

describe('Track: el resumen como aviso en la bandeja (Pulse)', () => {
  const notices = async (userId: string) =>
    (await getDb()
      .prepare("SELECT type, title, body, href, source_id, read_at FROM notifications WHERE user_id = ? AND source_type = 'track_pulse' ORDER BY created_at")
      .all(userId)) as Array<{ type: string; title: string; body: string | null; href: string; source_id: string; read_at: string | null }>;

  it('llega a la bandeja con cuántos updates y de qué, abre Track › Updates y no se repite si el email se reintenta', async () => {
    const at = monday();
    const s = await setup('tpi-ok', at);
    await setUpdatesEmail(s.w.member.id, 'daily', 'UTC');
    // El email falla: el aviso ya está en la bandeja.
    mail.fail = true;
    expect(await sendTrackUpdatesEmails({ now: at })).toBe(0);
    expect(await notices(s.w.member.id)).toMatchObject([
      { type: 'track_pulse', title: 'Pulse: 1 new update on what you follow', body: 'Launch tpi-ok', href: '/app/track/updates', read_at: null },
    ]);
    // El reintento manda el email y no repite el aviso.
    mail.fail = false;
    expect(await sendTrackUpdatesEmails({ now: new Date(at.getTime() + 3_600_000) })).toBe(1);
    expect(mail.sent.map((m) => m.to)).toEqual([s.w.member.email]);
    expect(await notices(s.w.member.id)).toHaveLength(1);
    // Nunca al que escribió el update ni a quien no lo pidió.
    expect(await notices(s.w.owner.id)).toEqual([]);
    expect(await notices(s.w.friend.id)).toEqual([]);

    // En la bandeja: pestaña Other, con su razón, y abre su página (no el panel de al lado).
    const page = await listInboxNotifications(s.w.member.id, { filter: parseInboxFilter(new URLSearchParams()) });
    const item = page.rows.find((r) => r.source_type === 'track_pulse');
    expect(item).toMatchObject({ kind: 'project', reason: 'pulse', tab: 'other' });
    expect(inboxPanelTarget(item!)).toBeNull();
  });

  it('semanal, muchos updates y de varios projects: el título dice cuántos y el cuerpo nombra tres y cuántos más', async () => {
    const at = monday();
    const s = await setup('tpi-many', at);
    const scope = { teamId: s.w.team.id, ownerId: s.w.owner.id };
    for (const name of ['B', 'C', 'D', 'E']) {
      const p = await createPlan(scope, s.w.owner.id, planCreateSchema.parse({ name: `${name} tpi-many` }));
      if (!p.ok) throw new Error(p.error);
      await setPlanFollow(p.plan.id, s.w.member.id, true);
      const u = await createPlanUpdate(p.plan, s.w.owner.id, { health: 'on_track', body: `Update ${name}` });
      await getDb().prepare('UPDATE track_plan_updates SET created_at = ? WHERE id = ?').run(new Date(at.getTime() - 7_200_000).toISOString(), u.id);
    }
    await setUpdatesEmail(s.w.member.id, 'weekly', 'UTC', undefined, { email: false });
    expect(await sendTrackUpdatesEmails({ now: at })).toBe(1);
    const [n] = await notices(s.w.member.id);
    expect(n.title).toBe('Weekly Pulse: 5 new updates on what you follow');
    expect(n.body).toMatch(/^[^,]+, [^,]+, [^,]+ and 2 more$/);
  });

  it('solo en la bandeja no manda email; solo por email no deja aviso; sin ninguno, nada', async () => {
    const at = monday();
    const inboxOnly = await setup('tpi-inbox', at);
    await setUpdatesEmail(inboxOnly.w.member.id, 'daily', 'UTC', undefined, { inbox: true, email: false });
    expect(await sendTrackUpdatesEmails({ now: at })).toBe(1);
    expect(mail.sent).toEqual([]);
    expect(await notices(inboxOnly.w.member.id)).toHaveLength(1);

    const at2 = monday();
    const emailOnly = await setup('tpi-email', at2);
    await setUpdatesEmail(emailOnly.w.member.id, 'daily', 'UTC', undefined, { inbox: false, email: true });
    expect(await sendTrackUpdatesEmails({ now: at2 })).toBe(1);
    expect(mail.sent.map((m) => m.to)).toEqual([emailOnly.w.member.email]);
    expect(await notices(emailOnly.w.member.id)).toEqual([]);

    // Con la bandeja apagada, la baja del email apaga el resumen.
    mail.sent = [];
    await unsubscribeUpdatesEmail(emailOnly.w.member.id);
    expect(await updatesPrefs(emailOnly.w.member.id)).toEqual({ frequency: 'off', inbox: false, email: false, saved: true });

    const at3 = monday();
    const none = await setup('tpi-none', at3);
    await setUpdatesEmail(none.w.member.id, 'daily', 'UTC', undefined, { inbox: false, email: false });
    expect(await sendTrackUpdatesEmails({ now: at3 })).toBe(0);
    expect(mail.sent).toEqual([]);
    expect(await notices(none.w.member.id)).toEqual([]);
  });

  it('quien ya no tiene Track en ese workspace (se fue, invitado, la app apagada) no ve el aviso guardado', async () => {
    const hiddenAfter = async (label: string, restrict: (s: Awaited<ReturnType<typeof setup>>) => Promise<unknown>) => {
      const at = monday();
      const s = await setup(label, at);
      await setUpdatesEmail(s.w.member.id, 'daily', 'UTC', undefined, { email: false });
      expect(await sendTrackUpdatesEmails({ now: at })).toBe(1);
      const shown = async () => (await listVisibleNotifications(s.w.member.id)).filter((n) => n.source_type === 'track_pulse');
      expect(await shown()).toHaveLength(1);
      await restrict(s);
      expect(await shown()).toEqual([]);
    };
    await hiddenAfter('tpi-gone', (s) => getDb().prepare('DELETE FROM team_members WHERE team_id = ? AND user_id = ?').run(s.w.team.id, s.w.member.id));
    await hiddenAfter('tpi-guest', (s) => getDb().prepare("UPDATE team_members SET role = 'guest' WHERE team_id = ? AND user_id = ?").run(s.w.team.id, s.w.member.id));
    await hiddenAfter('tpi-app', (s) => saveWorkspaceAppRule(s.w.owner.id, 'track', { mode: 'some', people: [s.w.friend.id], teams: [], denied: [] }, s.w.owner.id));
  });
});

describe('Track: frecuencia por defecto del resumen para el workspace', () => {
  const notices = async (userId: string) =>
    (await getDb().prepare("SELECT title FROM notifications WHERE user_id = ? AND source_type = 'track_pulse' ORDER BY created_at").all(userId)) as Array<{ title: string }>;
  /** Nadie del workspace eligió la suya (sin fila). */
  const forget = (...ids: string[]) => getDb().prepare(`DELETE FROM track_updates_email_prefs WHERE user_id IN (${ids.map(() => '?').join(', ')})`).run(...ids);

  it('quien no eligió recibe el aviso en la bandeja (sin email) con la frecuencia del workspace; quien eligió, la suya', async () => {
    const at = monday();
    const s = await setup('tpd-ws', at);
    const scope = { teamId: s.w.team.id, ownerId: s.w.owner.id };
    await forget(s.w.member.id, s.w.friend.id, s.w.owner.id);
    // Sin frecuencia por defecto: nada.
    expect(await sendTrackUpdatesEmails({ now: at })).toBe(0);
    expect(await notices(s.w.member.id)).toEqual([]);

    await setPulseDefault(scope, 'daily', s.w.owner.id, at);
    expect(await pulseDefault(`${s.w.team.id}:${s.w.owner.id}`)).toBe('daily');
    expect(await sendTrackUpdatesEmails({ now: new Date(at.getTime() + 60_000) })).toBe(1);
    expect(await notices(s.w.member.id)).toEqual([{ title: 'Pulse: 1 new update on what you follow' }]);
    // Nadie recibe un email que no pidió.
    expect(mail.sent).toEqual([]);
    expect(await updatesPrefs(s.w.member.id)).toEqual({ frequency: 'default', inbox: true, email: false, saved: true });
    // Una vez por día.
    expect(await sendTrackUpdatesEmails({ now: new Date(at.getTime() + 3_600_000) })).toBe(0);

    // Quien la apagó para sí no la recibe aunque el workspace la tenga prendida.
    const at2 = monday();
    const off = await setup('tpd-off', at2);
    await forget(off.w.friend.id, off.w.owner.id);
    await setUpdatesEmail(off.w.member.id, 'off', 'UTC');
    await setPulseDefault({ teamId: off.w.team.id, ownerId: off.w.owner.id }, 'daily', off.w.owner.id, at2);
    expect(await sendTrackUpdatesEmails({ now: at2 })).toBe(0);
    expect(await notices(off.w.member.id)).toEqual([]);

    // Quien eligió la suya (semanal, con email) sigue la suya: el martes nada, el lunes el email y el aviso.
    const at3 = monday();
    const own = await setup('tpd-own', at3);
    await forget(own.w.friend.id, own.w.owner.id);
    await setUpdatesEmail(own.w.member.id, 'weekly', 'UTC');
    await setPulseDefault({ teamId: own.w.team.id, ownerId: own.w.owner.id }, 'daily', own.w.owner.id, at3);
    expect(await sendTrackUpdatesEmails({ now: new Date(at3.getTime() - 6 * 86_400_000) })).toBe(0);
    expect(await sendTrackUpdatesEmails({ now: at3 })).toBe(1);
    expect(mail.sent.map((m) => m.to)).toEqual([own.w.member.email]);
    expect(await notices(own.w.member.id)).toEqual([{ title: 'Weekly Pulse: 1 new update on what you follow' }]);

    for (const w of [s.w, off.w, own.w]) await setPulseDefault({ teamId: w.team.id, ownerId: w.owner.id }, 'off', w.owner.id, at3);
  });

  it('semanal por defecto: los lunes; y al prenderla no llega de golpe lo de antes', async () => {
    const at = monday();
    const s = await setup('tpd-week', at);
    const scope = { teamId: s.w.team.id, ownerId: s.w.owner.id };
    await forget(s.w.member.id, s.w.friend.id, s.w.owner.id);
    // Lo eligió antes "lo del workspace" y le quedó una ventana vieja de ese workspace.
    await setUpdatesEmail(s.w.member.id, 'default', 'UTC', undefined, { inbox: true, email: false });
    const key = `${s.w.team.id}:${s.w.owner.id}`;
    await getDb()
      .prepare('INSERT INTO track_updates_email_windows (user_id, workspace_key, last_sent_at) VALUES (?, ?, ?)')
      .run(s.w.member.id, key, new Date(at.getTime() - 90 * 86_400_000).toISOString());
    const old = 'Update from two months ago';
    await s.post(s.w.friend.id, old);
    await dateUpdate(old, new Date(at.getTime() - 60 * 86_400_000));

    await setPulseDefault(scope, 'weekly', s.w.owner.id, at);
    const win = (await getDb().prepare('SELECT last_sent_at FROM track_updates_email_windows WHERE user_id = ? AND workspace_key = ?').get(s.w.member.id, key)) as {
      last_sent_at: string;
    };
    expect(Date.parse(win.last_sent_at)).toBe(at.getTime() - 7 * 86_400_000);
    // Martes: nada; lunes: el aviso, sin lo de hace dos meses (cuenta solo el update de la semana).
    expect(await sendTrackUpdatesEmails({ now: new Date(at.getTime() - 6 * 86_400_000) })).toBe(0);
    expect(await sendTrackUpdatesEmails({ now: at })).toBe(1);
    expect(await notices(s.w.member.id)).toEqual([{ title: 'Weekly Pulse: 1 new update on what you follow' }]);
    await setPulseDefault(scope, 'off', s.w.owner.id, at);
  });

  it('la ruta: la ve quien es del workspace, la cambia solo un admin', async () => {
    const w = await workspaceWithMember('tpd-api');
    const put = (body: unknown) =>
      defaultRoute.PUT(new Request('http://x/api/track/pulse-default', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }));
    session.user = null;
    expect((await defaultRoute.GET()).status).toBe(401);
    expect((await put({ frequency: 'daily' })).status).toBe(401);
    session.user = { ...asMember(w.owner, w.member), team: w.team } as SessionUser;
    expect(await (await defaultRoute.GET()).json()).toEqual({ frequency: 'off', admin: false });
    expect((await put({ frequency: 'daily' })).status).toBe(403);
    session.user = { ...asOwner(w.owner), team: w.team } as SessionUser;
    expect((await put({ frequency: 'hourly' })).status).toBe(400);
    expect((await put({ frequency: 'weekly' })).status).toBe(200);
    expect(await (await defaultRoute.GET()).json()).toEqual({ frequency: 'weekly', admin: true });
    // Es del workspace del equipo: el propio del owner sigue sin una.
    expect(await pulseDefault(`${w.team.id}:${w.owner.id}`)).toBe('weekly');
    expect(await pulseDefault(`:${w.owner.id}`)).toBe('off');
    session.user = { ...asMember(w.owner, w.member), team: w.team } as SessionUser;
    expect(await (await defaultRoute.GET()).json()).toEqual({ frequency: 'weekly', admin: false });
    // Quien no eligió ve "lo del workspace" en sus ajustes; elegir una propia sigue andando.
    expect(await (await route.GET()).json()).toEqual({ frequency: 'default', inbox: true, email: false });
    session.user = null;
    await setPulseDefault({ teamId: w.team.id, ownerId: w.owner.id }, 'off', w.owner.id);
  });
});
