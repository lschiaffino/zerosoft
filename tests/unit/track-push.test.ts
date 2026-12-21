/**
 * Track: avisos push (lib/track-push.ts y /api/track/notify-prefs/push).
 * Apagados por defecto; al prender, solo lo nuevo; los tipos elegidos; un solo
 * push por navegador con varios avisos; lo más importante primero y como mucho
 * cinco por minuto; dos corridas a la vez no duplican; un issue que la persona
 * ya no ve, un aviso leído o pospuesto no salen; al entregarlo (el service
 * worker pide los pendientes) se vuelve a mirar que siga sin leer. La ruta:
 * anónimo y token delegado 401, prender sin ningún navegador 409, con la
 * suscripción de este navegador queda prendido. Datos inventados; el push es
 * el falso (GROUPS_PUSH_FAKE).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SessionUser } from '@/lib/session';
import type { UserRow } from '@/lib/db';
import { getDb } from '@/lib/db';
import { addMember, createTeam } from '@/lib/teams';
import { createIssue, createProject } from '@/lib/track-data';
import { createNotification } from '@/lib/notifications';
import { runAsDelegated } from '@/lib/mcp/identity';
import { fakePushes, saveSubscription, takePending } from '@/lib/groups-push';
import { getPushPrefs, pushCategory, pushMessage, pushUrl, PUSH_MAX_PER_RUN, sendTrackPushNotifications, setPushPrefs } from '@/lib/track-push';
import { makeUser } from './helpers';

const session = vi.hoisted(() => ({ user: null as SessionUser | null }));
vi.mock('@/lib/session', async (orig) => ({ ...((await orig()) as object), getCurrentUser: async () => session.user }));

const route = await import('@/app/api/track/notify-prefs/push/route');

beforeEach(() => vi.stubEnv('GROUPS_PUSH_FAKE', '1'));
afterEach(() => {
  vi.unstubAllEnvs();
  session.user = null;
});

const rand = () => crypto.randomUUID().slice(0, 6);
const later = () => new Date(Date.now() + 10_000);
const past = () => new Date(Date.now() - 60_000);

async function workspace(label: string) {
  const owner = await makeUser(`${label}-owner`);
  const member = await makeUser(`${label}-member`);
  const team = await createTeam(owner.id, 'Acme');
  await addMember(team.id, member.id, 'member');
  const project = await createProject(owner.id, team.id, { name: 'Alpha', slug: `p${rand()}` });
  const as = (u: UserRow): SessionUser =>
    (u.id === owner.id ? { ...owner, team, role: 'owner', apps: '*' } : { ...owner, actingUser: u, team, role: 'member', apps: '*' }) as unknown as SessionUser;
  return { owner, member, team, project, as };
}

async function notify(userId: string, issue: { id: string; identifier: string; title: string }, type: 'assigned' | 'comment' | 'mention' | 'status_change' | 'track_reminder' = 'assigned', sourceType = 'track_issue') {
  return createNotification({
    userId,
    type,
    title: 'x',
    body: issue.title,
    href: `/app/track/issues/${issue.id}`,
    sourceType,
    sourceId: issue.id,
    meta: { actorName: 'Ana', issueIdentifier: issue.identifier },
  });
}

async function subscribe(ws: string, personId: string) {
  const endpoint = `http://push.test/${rand()}-${rand()}`;
  await saveSubscription(ws, personId, { endpoint, keys: { p256dh: 'k', auth: 'a' } });
  return endpoint;
}

async function pending(personId: string) {
  return (await getDb().prepare("SELECT user_id, chat_id, title, body, url FROM groups_notifications WHERE person_id = ? AND url LIKE '/%/app/track%' ORDER BY rowid").all(personId)) as Array<{
    user_id: string;
    chat_id: string;
    title: string;
    body: string;
    url: string;
  }>;
}

const pushesTo = (endpoint: string) => fakePushes().filter((p) => p.endpoint === endpoint).length;

describe('Track push: preferencias', () => {
  it('apagados por defecto, con todos los tipos; prender y elegir tipos', async () => {
    const u = await makeUser('tpp');
    expect(await getPushPrefs(u.id)).toMatchObject({ enabled: false, types: ['assigned', 'mentions', 'comments', 'status', 'reminders'] });
    await setPushPrefs(u.id, { enabled: true, types: ['assigned', 'mentions'] });
    expect(await getPushPrefs(u.id)).toMatchObject({ enabled: true, types: ['assigned', 'mentions'] });
    // Cambiar solo los tipos deja prendido; el email sigue apagado.
    await setPushPrefs(u.id, { types: ['reminders'] });
    expect(await getPushPrefs(u.id)).toMatchObject({ enabled: true, types: ['reminders'] });
    const row = (await getDb().prepare('SELECT email_mode FROM track_notify_prefs WHERE user_id = ?').get(u.id)) as { email_mode: string };
    expect(row.email_mode).toBe('off');
  });

  it('casillas: asignaciones, menciones, comentarios, estado y recordatorios (SLA incluido); las vistas no', () => {
    expect(pushCategory({ type: 'assigned', source_type: 'track_issue' })).toBe('assigned');
    expect(pushCategory({ type: 'mention', source_type: 'track_comment' })).toBe('mentions');
    expect(pushCategory({ type: 'track_reminder', source_type: 'track_issue' })).toBe('reminders');
    expect(pushCategory({ type: 'issue_update', source_type: 'track_sla' })).toBe('reminders');
    expect(pushCategory({ type: 'track_view', source_type: 'track_issue' })).toBeNull();
    expect(pushCategory({ type: 'chat_message', source_type: 'groups_chat' })).toBeNull();
  });

  it('el texto: la línea de la bandeja en el idioma de la persona y el título del issue; el link, dentro de Track', () => {
    const item = { id: 'n', type: 'assigned', source_type: 'track_issue', source_id: 'i', title: 'x', body: 'Viejo', href: '/app/track/issues/i', meta: JSON.stringify({ actorName: 'Ana', issueIdentifier: 'ENG-7' }), created_at: '' };
    const m = pushMessage(item, 'es', { title: 'Checkout falla' });
    expect(m.title).toContain('Ana');
    expect(m.title).toContain('ENG-7');
    expect(m.body).toBe('Checkout falla');
    expect(pushUrl(item, 'es')).toBe('/es/app/track/issues/i');
    expect(pushUrl({ href: 'https://evil.test/x' }, 'en')).toBe('/en/app/track/inbox');
    expect(pushUrl({ href: '//evil.test' }, 'en')).toBe('/en/app/track/inbox');
  });
});

describe('Track push: envío', () => {
  it('sale lo elegido, después de prender, en un solo push por navegador', async () => {
    const w = await workspace('tps');
    const issue = await createIssue(w.project.id, w.owner.id, { title: 'Checkout fails' });
    const endpoint = await subscribe(w.owner.id, w.member.id);
    const old = await notify(w.member.id, issue, 'assigned');
    await getDb().prepare('UPDATE notifications SET created_at = ? WHERE id = ?').run(new Date(Date.now() - 5 * 60_000).toISOString(), old.id);
    await setPushPrefs(w.member.id, { enabled: true, types: ['assigned', 'mentions'], locale: 'en' }, past());
    const assigned = await notify(w.member.id, issue, 'assigned');
    const mention = await notify(w.member.id, issue, 'mention', 'track_comment');
    const comment = await notify(w.member.id, issue, 'comment', 'track_comment');
    const before = pushesTo(endpoint);
    expect(await sendTrackPushNotifications({ now: later() })).toBe(1);
    expect(pushesTo(endpoint) - before).toBe(1);
    const rows = await pending(w.member.id);
    expect(rows.map((r) => r.chat_id)).toEqual([assigned.id, mention.id]);
    expect(rows.map((r) => r.chat_id)).not.toContain(comment.id);
    expect(rows.map((r) => r.chat_id)).not.toContain(old.id);
    expect(rows[0]).toMatchObject({ user_id: w.owner.id, body: 'Checkout fails', url: `/en/app/track/issues/${issue.id}` });
    expect(rows[0].title).toContain(issue.identifier);
    // El próximo minuto no repite nada.
    await sendTrackPushNotifications({ now: new Date(later().getTime() + 60_000) });
    expect(await pending(w.member.id)).toHaveLength(2);
  });

  it('apagados o sin navegador: no sale nada', async () => {
    const w = await workspace('tpo');
    const issue = await createIssue(w.project.id, w.owner.id, { title: 'Off' });
    await notify(w.member.id, issue, 'assigned');
    await sendTrackPushNotifications({ now: later() });
    expect(await pending(w.member.id)).toHaveLength(0);
    await setPushPrefs(w.member.id, { enabled: true }, past());
    await notify(w.member.id, issue, 'assigned');
    await sendTrackPushNotifications({ now: later() });
    expect(await pending(w.member.id)).toHaveLength(0);
  });

  it('una edición masiva: como mucho cinco por minuto y la asignación va primero', async () => {
    const w = await workspace('tpm');
    const issue = await createIssue(w.project.id, w.owner.id, { title: 'Bulk' });
    await subscribe(w.owner.id, w.member.id);
    await setPushPrefs(w.member.id, { enabled: true }, past());
    for (let i = 0; i < 12; i++) await notify(w.member.id, issue, 'status_change');
    const assigned = await notify(w.member.id, issue, 'assigned');
    await sendTrackPushNotifications({ now: later() });
    const rows = await pending(w.member.id);
    expect(rows).toHaveLength(PUSH_MAX_PER_RUN);
    expect(rows[0].chat_id).toBe(assigned.id);
  });

  it('dos corridas a la vez mandan cada aviso una sola vez', async () => {
    const w = await workspace('tpc');
    const issue = await createIssue(w.project.id, w.owner.id, { title: 'Race' });
    await subscribe(w.owner.id, w.member.id);
    await setPushPrefs(w.member.id, { enabled: true }, past());
    const a = await notify(w.member.id, issue, 'assigned');
    const at = later();
    await Promise.all([sendTrackPushNotifications({ now: at }), sendTrackPushNotifications({ now: at }), sendTrackPushNotifications({ now: at })]);
    expect((await pending(w.member.id)).map((r) => r.chat_id)).toEqual([a.id]);
  });

  it('un issue que ya no ve, un aviso leído o pospuesto: no salen', async () => {
    const w = await workspace('tph');
    const issue = await createIssue(w.project.id, w.owner.id, { title: 'Hidden' });
    await subscribe(w.owner.id, w.member.id);
    await setPushPrefs(w.member.id, { enabled: true }, past());
    const read = await notify(w.member.id, issue, 'assigned');
    await getDb().prepare('UPDATE notifications SET read_at = ? WHERE id = ?').run(new Date().toISOString(), read.id);
    const snoozed = await notify(w.member.id, issue, 'mention');
    await getDb().prepare('UPDATE notifications SET snoozed_until = ? WHERE id = ?').run(new Date(Date.now() + 3_600_000).toISOString(), snoozed.id);
    await sendTrackPushNotifications({ now: later() });
    expect(await pending(w.member.id)).toHaveLength(0);
    await notify(w.member.id, issue, 'assigned');
    await getDb().prepare("UPDATE track_projects SET visibility = 'private' WHERE id = ?").run(w.project.id);
    await sendTrackPushNotifications({ now: new Date(later().getTime() + 60_000) });
    expect(await pending(w.member.id)).toHaveLength(0);
  });

  it('al entregarlo se vuelve a mirar: si ya lo leyó en la app, el service worker no lo recibe', async () => {
    const w = await workspace('tpd');
    const issue = await createIssue(w.project.id, w.owner.id, { title: 'Deliver' });
    await subscribe(w.owner.id, w.member.id);
    await setPushPrefs(w.member.id, { enabled: true }, past());
    const a = await notify(w.member.id, issue, 'assigned');
    const b = await notify(w.member.id, issue, 'mention');
    await sendTrackPushNotifications({ now: later() });
    await getDb().prepare('UPDATE notifications SET read_at = ? WHERE id = ?').run(new Date().toISOString(), b.id);
    const got = await takePending(w.owner.id, w.member.id);
    expect(got.map((n) => n.url)).toEqual([`/en/app/track/issues/${issue.id}`]);
    expect(got[0].title).toContain(issue.identifier);
    // Una sola vez, y otra persona no ve nada.
    expect(await takePending(w.owner.id, w.member.id)).toHaveLength(0);
    expect(await takePending(w.owner.id, w.owner.id)).toHaveLength(0);
    expect(a.id).toBeTruthy();
  });

  it('una persona con navegadores en dos workspaces: una fila por workspace y un push por navegador', async () => {
    const w = await workspace('tpw');
    const issue = await createIssue(w.project.id, w.owner.id, { title: 'Two' });
    const e1 = await subscribe(w.owner.id, w.member.id);
    const e2 = await subscribe(w.member.id, w.member.id);
    await setPushPrefs(w.member.id, { enabled: true }, past());
    await notify(w.member.id, issue, 'assigned');
    const [b1, b2] = [pushesTo(e1), pushesTo(e2)];
    expect(await sendTrackPushNotifications({ now: later() })).toBe(2);
    expect([pushesTo(e1) - b1, pushesTo(e2) - b2]).toEqual([1, 1]);
    expect((await pending(w.member.id)).map((r) => r.user_id).sort()).toEqual([w.owner.id, w.member.id].sort());
  });
});

describe('Track push: la ruta', () => {
  function put(body: unknown) {
    return new Request('http://x/api/track/notify-prefs/push', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  }

  it('anónimo y token delegado: 401', async () => {
    const w = await workspace('tpa');
    session.user = null;
    expect((await route.GET()).status).toBe(401);
    expect((await route.PUT(put({ enabled: true }))).status).toBe(401);
    session.user = w.as(w.member);
    const delegated = await runAsDelegated({ real: w.member, pinnedTeamId: w.team.id, apiPath: '/api/track/notify-prefs/push' }, () => route.PUT(put({ enabled: true })));
    expect(delegated.status).toBe(401);
    expect((await getPushPrefs(w.member.id)).enabled).toBe(false);
  });

  it('prender sin navegador es 409; con la suscripción de este navegador queda prendido y la guarda en este workspace', async () => {
    const w = await workspace('tpr');
    session.user = w.as(w.member);
    const first = await route.GET();
    expect(await first.json()).toMatchObject({ available: true, enabled: false, devices: 0 });
    expect((await route.PUT(put({ enabled: true }))).status).toBe(409);
    expect((await route.PUT(put({ enabled: true, subscription: { endpoint: 'javascript:alert(1)' } }))).status).toBe(400);
    expect((await route.PUT(put({ enabled: true, types: [] }))).status).toBe(400);
    const endpoint = `http://push.test/${rand()}`;
    const on = await route.PUT(put({ enabled: true, types: ['assigned'], locale: 'es', subscription: { endpoint, keys: { p256dh: 'k', auth: 'a' } } }));
    expect(on.status).toBe(200);
    expect(await on.json()).toMatchObject({ enabled: true, types: ['assigned'], devices: 1 });
    const sub = (await getDb().prepare('SELECT user_id, person_id FROM groups_push_subscriptions WHERE endpoint = ?').get(endpoint)) as { user_id: string; person_id: string };
    expect(sub).toEqual({ user_id: w.owner.id, person_id: w.member.id });
    // El dueño no ve las preferencias de la persona.
    session.user = w.as(w.owner);
    expect(await (await route.GET()).json()).toMatchObject({ enabled: false, devices: 0 });
  });
});
