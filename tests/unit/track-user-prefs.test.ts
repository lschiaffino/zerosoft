/**
 * Preferencias de Track por persona (lib/track-user-prefs.ts), como
 * Preferences › Automations and workflows de Linear: leer y guardar, copiar la
 * rama (pasa a en curso y asigna), pasar a en curso asigna (PATCH y edición
 * masiva), y el acceso: anónimo, otro workspace, quien no es miembro del team.
 */
import { describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { addMember, createTeam } from '@/lib/teams';
import { createIssue, createProject, getIssue, listStatuses } from '@/lib/track-data';
import { runAsTrackViewer, setProjectVisibility } from '@/lib/track-access';
import { branchCopyShouldStart, getTrackHome } from '@/lib/track-user-prefs';
import { parseTrackHome, parseTrackHomeValue, parseTrackHomeView, trackHomePath, trackHomeValue, TRACK_HOME_VIEWS } from '@/lib/track-home';
import { resolveTrackHomePath } from '@/lib/track-home-resolve';
import { createCycle, createIssueView } from '@/lib/track-data';
import { createListView } from '@/lib/track-list-views';
import { setViewFavorite, setViewShared } from '@/lib/track-ux';
import targetMigration from '@/lib/schema/migration-files/20261224_2240_track_home_target';
import migration from '@/lib/schema/migration-files/20261223_0836_track_user_prefs';
import homeMigration from '@/lib/schema/migration-files/20261224_1805_track_home_view';
import { getClient } from '@/lib/db';
import { makeUser } from './helpers';

const session = vi.hoisted(() => ({ user: null as null | Record<string, unknown> }));
vi.mock('@/lib/session', async (orig) => ({
  ...((await orig()) as object),
  getCurrentUser: async () => session.user,
  realUserId: (u: { id: string; actingUser?: { id: string } }) => u.actingUser?.id ?? u.id,
  isWorkspaceAdmin: (u: { role?: string }) => u.role === 'owner' || u.role === 'admin',
}));
vi.mock('next/server', async (orig) => ({
  ...(await orig<typeof import('next/server')>()),
  after: () => undefined,
}));

const prefsRoute = await import('@/app/api/track/preferences/route');
const branchRoute = await import('@/app/api/track/issues/branch-copy/route');
const issueRoute = await import('@/lib/routes/track/issues/[id]/route');
const bulkRoute = await import('@/app/api/track/issues/bulk/route');

const json = (method: string, body?: unknown) =>
  new NextRequest('http://x/api', {
    method,
    headers: { 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  }) as never;
const params = (id: string) => ({ params: Promise.resolve({ id }) });
const app = { source: 'app' as const };

async function setup(label: string) {
  const owner = await makeUser(`${label}o`);
  const member = await makeUser(`${label}m`);
  const other = await makeUser(`${label}x`);
  const team = await createTeam(owner.id, 'Team');
  await addMember(team.id, member.id, 'member');
  const project = await createProject(owner.id, team.id, { name: 'Web' });
  const statuses = await listStatuses(project.id);
  const byCat = (c: string) => statuses.find((s) => s.category === c)!;
  const as = (u: typeof owner, role = 'member') => (u.id === owner.id ? { ...owner, team, role: 'owner' } : { ...owner, actingUser: u, team, role });
  const issue = (title: string, extra: Record<string, unknown> = {}) =>
    createIssue(project.id, owner.id, { title, description: [], statusId: byCat('todo').id, ...extra } as Parameters<typeof createIssue>[2], app);
  return { owner, member, other, team, project, byCat, as, issue };
}

async function prefs(body: unknown) {
  const res = await prefsRoute.PUT(json('PUT', body));
  expect(res.status).toBe(200);
  return ((await res.json()) as { prefs: Record<string, boolean> }).prefs;
}

describe('Track: preferencias por persona', () => {
  it('arrancan apagadas, se guardan de a una y son de cada persona', async () => {
    const s = await setup('pref-rw');
    session.user = s.as(s.member);
    let res = await prefsRoute.GET();
    expect(await res.json()).toEqual({
      prefs: { assignNewToMe: false, branchCopyStart: false, branchCopyAssign: false, startAssignsMe: false },
      homeView: 'overview',
      homeTarget: null,
      meId: s.member.id,
    });
    expect(await prefs({ assignNewToMe: true })).toEqual({ assignNewToMe: true, branchCopyStart: false, branchCopyAssign: false, startAssignsMe: false });
    expect(await prefs({ branchCopyStart: true })).toMatchObject({ assignNewToMe: true, branchCopyStart: true });
    // El owner del mismo workspace tiene las suyas.
    session.user = s.as(s.owner);
    res = await prefsRoute.GET();
    expect(((await res.json()) as { prefs: Record<string, boolean> }).prefs.assignNewToMe).toBe(false);
  });

  it('vista de inicio: se guarda sola, no toca las casillas, es de cada persona y solo acepta las que hay', async () => {
    const s = await setup('pref-home');
    session.user = s.as(s.member);
    await prefs({ assignNewToMe: true });
    let res = await prefsRoute.PUT(json('PUT', { homeView: 'my-issues' }));
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ homeView: 'my-issues', prefs: { assignNewToMe: true } });
    // Guardar una casilla no vuelve la vista al resumen.
    res = await prefsRoute.PUT(json('PUT', { startAssignsMe: true }));
    expect(await res.json()).toMatchObject({ homeView: 'my-issues', prefs: { assignNewToMe: true, startAssignsMe: true } });
    expect(await getTrackHome(s.member.id)).toEqual({ view: 'my-issues', target: null });
    expect(trackHomePath((await getTrackHome(s.member.id)).view)).toBe('/app/track/my-tasks');
    // El owner sigue en el resumen: /app/track no lo lleva a ningún lado.
    expect((await getTrackHome(s.owner.id)).view).toBe('overview');
    expect(trackHomePath('overview')).toBeNull();
    // Quien nunca guardó casillas también puede elegir la vista.
    session.user = s.as(s.owner);
    res = await prefsRoute.PUT(json('PUT', { homeView: 'inbox' }));
    expect(await res.json()).toMatchObject({ homeView: 'inbox', prefs: { assignNewToMe: false } });
    // Una vista que no existe: 400 y nada cambia.
    res = await prefsRoute.PUT(json('PUT', { homeView: '/app/crm' }));
    expect(res.status).toBe(400);
    expect((await getTrackHome(s.owner.id)).view).toBe('inbox');
    expect(parseTrackHomeView('https://example.com')).toBe('overview');
    expect(TRACK_HOME_VIEWS.map((v) => trackHomePath(v))).toEqual([null, '/app/track/my-tasks', '/app/track/inbox', '/app/track/issues', null, null]);
  });

  it('vista de inicio con destino: el valor del selector, y lo que no es un destino válido vuelve al resumen', () => {
    expect(trackHomeValue({ view: 'inbox', target: null })).toBe('inbox');
    expect(parseTrackHomeValue('current-cycle|abc-123')).toEqual({ view: 'current-cycle', target: 'abc-123' });
    expect(parseTrackHomeValue(trackHomeValue({ view: 'favorite', target: 'pview:abc' }))).toEqual({ view: 'favorite', target: 'pview:abc' });
    // Una vista fija no guarda destino; una con destino sin uno válido es el resumen.
    expect(parseTrackHome('inbox', 'view:x')).toEqual({ view: 'inbox', target: null });
    expect(parseTrackHome('current-cycle', null)).toEqual({ view: 'overview', target: null });
    expect(parseTrackHome('current-cycle', '../../crm')).toEqual({ view: 'overview', target: null });
    // Solo vistas: un issue o un project con estrella no son una vista de inicio, y nunca una dirección.
    for (const bad of ['issue:abc', 'plan:abc', 'view:', '/app/crm', 'https://example.com', 'view:a b'])
      expect(parseTrackHome('favorite', bad), bad).toEqual({ view: 'overview', target: null });
  });

  it('cycle en curso: lleva al cycle del team, a su lista si no hay ninguno, y al resumen si el team no está a su alcance', async () => {
    const s = await setup('pref-cyc');
    session.user = s.as(s.member);
    const today = '2027-03-10';
    const go = (u: typeof s.owner) => runAsTrackViewer(u.id, async () => resolveTrackHomePath(await getTrackHome(u.id), s.as(u) as never, today), 'app');
    let res = await prefsRoute.PUT(json('PUT', { homeView: 'current-cycle', homeTarget: s.project.id }));
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ homeView: 'current-cycle', homeTarget: s.project.id });
    // Sin cycles: la lista de cycles del team.
    expect(await go(s.member)).toBe(`/app/track/cycles?team=${s.project.slug.toUpperCase()}`);
    await createCycle(s.project.id, { name: 'Pasado', startAt: '2027-02-01', endAt: '2027-02-14' });
    const current = await createCycle(s.project.id, { name: 'Ahora', startAt: '2027-03-08', endAt: '2027-03-21' });
    expect(await go(s.member)).toBe(`/app/track/cycles/${current.id}`);
    // Team privado sin acceso: el resumen (null), sin su clave ni su cycle en la dirección.
    await setProjectVisibility(s.project.id, 'private', s.owner.id);
    expect(await go(s.member)).toBeNull();
    await setProjectVisibility(s.project.id, 'workspace', s.owner.id);
    expect(await go(s.member)).toBe(`/app/track/cycles/${current.id}`);
    // Desde otro workspace (las preferencias son de la persona): el resumen.
    const elsewhere = await createTeam(s.member.id, 'Otro');
    const there = { ...s.member, team: elsewhere, role: 'owner' };
    expect(await runAsTrackViewer(s.member.id, async () => resolveTrackHomePath(await getTrackHome(s.member.id), there as never, today), 'app')).toBeNull();
    // Sin destino o con uno que no es un team: 400.
    res = await prefsRoute.PUT(json('PUT', { homeView: 'current-cycle' }));
    expect(res.status).toBe(400);
    res = await prefsRoute.PUT(json('PUT', { homeView: 'inbox', homeTarget: s.project.id }));
    expect(res.status).toBe(400);
    res = await prefsRoute.PUT(json('PUT', { homeTarget: s.project.id }));
    expect(res.status).toBe(400);
    // Volver a una vista fija borra el destino.
    res = await prefsRoute.PUT(json('PUT', { homeView: 'issues', homeTarget: null }));
    expect(await res.json()).toMatchObject({ homeView: 'issues', homeTarget: null });
    expect(await go(s.member)).toBe('/app/track/issues');
  });

  it('vista favorita: una de team con estrella o una personal; si deja de ser favorita o de verse, el resumen', async () => {
    const s = await setup('pref-fav');
    const go = (u: typeof s.owner) => runAsTrackViewer(u.id, async () => resolveTrackHomePath(await getTrackHome(u.id), s.as(u) as never), 'app');
    // Vista de team compartida por el owner, con estrella del miembro.
    const view = await createIssueView(s.project.id, s.owner.id, { name: 'Urgentes', viewType: 'list', filters: {}, sort: 'newest' });
    await setViewShared(view.id, true);
    await setViewFavorite(view.id, s.member.id, true);
    session.user = s.as(s.member);
    let res = await prefsRoute.PUT(json('PUT', { homeView: 'favorite', homeTarget: `view:${view.id}` }));
    expect(res.status).toBe(200);
    expect(await go(s.member)).toBe(`/app/track/team/${s.project.id}?savedView=${view.id}`);
    // Pierde el acceso al team: el resumen. Lo recupera: vuelve.
    await setProjectVisibility(s.project.id, 'private', s.owner.id);
    expect(await go(s.member)).toBeNull();
    await setProjectVisibility(s.project.id, 'workspace', s.owner.id);
    expect(await go(s.member)).toBe(`/app/track/team/${s.project.id}?savedView=${view.id}`);
    // Le saca la estrella: el resumen.
    await setViewFavorite(view.id, s.member.id, false);
    expect(await go(s.member)).toBeNull();
    // Vista personal de My issues y de todos los issues.
    const mine = await createListView(s.member.id, s.team.id, 'mine:created', { name: 'Lo que abrí', viewType: 'list', filters: {}, sort: 'manual' });
    res = await prefsRoute.PUT(json('PUT', { homeView: 'favorite', homeTarget: `pview:${mine.id}` }));
    expect(res.status).toBe(200);
    expect(await go(s.member)).toBe(`/app/track/my-tasks?tab=created&savedView=${mine.id}`);
    // La vista personal de otra persona no es un destino: el resumen.
    session.user = s.as(s.owner);
    res = await prefsRoute.PUT(json('PUT', { homeView: 'favorite', homeTarget: `pview:${mine.id}` }));
    expect(res.status).toBe(200);
    expect(await go(s.owner)).toBeNull();
    // Un issue con estrella no es una vista.
    res = await prefsRoute.PUT(json('PUT', { homeView: 'favorite', homeTarget: 'issue:abc' }));
    expect(res.status).toBe(400);
  });

  it('sin sesión 401; claves desconocidas o valores que no son booleanos 400', async () => {
    session.user = null;
    expect((await prefsRoute.GET()).status).toBe(401);
    expect((await prefsRoute.PUT(json('PUT', { assignNewToMe: true }))).status).toBe(401);
    expect((await branchRoute.POST(json('POST', { issueId: 'x' }))).status).toBe(401);
    const u = await makeUser('pref-bad');
    session.user = { ...u, team: null, role: 'owner' };
    expect((await prefsRoute.PUT(json('PUT', { other: true }))).status).toBe(400);
    expect((await prefsRoute.PUT(json('PUT', { assignNewToMe: 'yes' }))).status).toBe(400);
    expect((await branchRoute.POST(json('POST', {}))).status).toBe(400);
  });

  it('copiar la rama: sin preferencias no cambia nada; con ellas pasa a en curso y asigna', async () => {
    const s = await setup('pref-br');
    const a = await s.issue('A');
    session.user = s.as(s.member);
    let res = await branchRoute.POST(json('POST', { issueId: a.id }));
    expect(await res.json()).toEqual({ issue: null });
    expect((await getIssue(a.id))?.status_id).toBe(s.byCat('todo').id);

    await prefs({ branchCopyStart: true, branchCopyAssign: true });
    res = await branchRoute.POST(json('POST', { issueId: a.id }));
    expect(res.status).toBe(200);
    const after = await getIssue(a.id);
    expect(after?.status_id).toBe(s.byCat('in_progress').id);
    expect(after?.assignee_id).toBe(s.member.id);

    // Ya en curso y con alguien asignado: no se mueve ni se reasigna.
    const b = await s.issue('B', { assigneeId: s.owner.id, statusId: s.byCat('in_progress').id });
    res = await branchRoute.POST(json('POST', { issueId: b.id }));
    expect(await res.json()).toEqual({ issue: null });
    expect((await getIssue(b.id))?.assignee_id).toBe(s.owner.id);

    // Terminado: no vuelve a en curso.
    const c = await s.issue('C', { statusId: s.byCat('done').id, assigneeId: s.owner.id });
    await branchRoute.POST(json('POST', { issueId: c.id }));
    expect((await getIssue(c.id))?.status_id).toBe(s.byCat('done').id);
  });

  it('copiar la rama solo mueve si solo eso está prendido; otro workspace recibe 404', async () => {
    const s = await setup('pref-br2');
    const a = await s.issue('A');
    session.user = s.as(s.member);
    await prefs({ branchCopyStart: true });
    await branchRoute.POST(json('POST', { issueId: a.id }));
    const after = await getIssue(a.id);
    expect(after?.status_id).toBe(s.byCat('in_progress').id);
    expect(after?.assignee_id).toBeNull();

    session.user = { ...s.other, team: null, role: 'owner' };
    await prefs({ branchCopyStart: true, branchCopyAssign: true });
    const b = await s.issue('B');
    expect((await branchRoute.POST(json('POST', { issueId: b.id }))).status).toBe(404);
    expect((await getIssue(b.id))?.status_id).toBe(s.byCat('todo').id);
  });

  it('pasar a en curso un issue sin nadie lo asigna a quien lo mueve, si lo pidió', async () => {
    const s = await setup('pref-start');
    const a = await s.issue('A');
    const b = await s.issue('B');
    const c = await s.issue('C');
    session.user = s.as(s.member);
    // Sin la preferencia: queda sin asignar.
    await issueRoute.PATCH(json('PATCH', { statusId: s.byCat('in_progress').id }), params(a.id));
    expect((await getIssue(a.id))?.assignee_id).toBeNull();

    await prefs({ startAssignsMe: true });
    await issueRoute.PATCH(json('PATCH', { statusId: s.byCat('in_progress').id }), params(b.id));
    expect((await getIssue(b.id))?.assignee_id).toBe(s.member.id);
    // Si el mismo cambio elige "sin asignar", gana lo elegido.
    await issueRoute.PATCH(json('PATCH', { statusId: s.byCat('in_progress').id, assigneeId: null }), params(c.id));
    expect((await getIssue(c.id))?.assignee_id).toBeNull();
    // A otro estado que no es en curso: nada.
    const d = await s.issue('D');
    await issueRoute.PATCH(json('PATCH', { statusId: s.byCat('done').id }), params(d.id));
    expect((await getIssue(d.id))?.assignee_id).toBeNull();

    // Edición masiva también.
    const e = await s.issue('E');
    const f = await s.issue('F', { assigneeId: s.owner.id });
    const res = await bulkRoute.POST(json('POST', { action: 'update', issueIds: [e.id, f.id], patch: { statusId: s.byCat('in_progress').id } }));
    expect(res.status).toBe(200);
    expect((await getIssue(e.id))?.assignee_id).toBe(s.member.id);
    expect((await getIssue(f.id))?.assignee_id).toBe(s.owner.id);
  });

  it('un team privado del que no es miembro: 404 y nada cambia', async () => {
    const s = await setup('pref-priv');
    const outsider = await makeUser('pref-privz');
    await addMember(s.team.id, outsider.id, 'member');
    await setProjectVisibility(s.project.id, 'private', s.owner.id);
    const a = await s.issue('A');
    session.user = s.as(outsider);
    await prefs({ branchCopyStart: true, branchCopyAssign: true, startAssignsMe: true });
    const res = await runAsTrackViewer(outsider.id, () => branchRoute.POST(json('POST', { issueId: a.id })), 'app');
    expect(res.status).toBe(404);
    const after = await getIssue(a.id);
    expect(after?.assignee_id).toBeNull();
    expect(after?.status_id).toBe(s.byCat('todo').id);
  });

  it('copiar la rama mueve solo desde backlog, por hacer o triage', () => {
    expect(branchCopyShouldStart('backlog', false)).toBe(true);
    expect(branchCopyShouldStart('todo', false)).toBe(true);
    expect(branchCopyShouldStart('in_progress', true)).toBe(false);
    expect(branchCopyShouldStart('done', false)).toBe(false);
    expect(branchCopyShouldStart('cancelled', false)).toBe(false);
    expect(branchCopyShouldStart(null, true)).toBe(true);
  });

  it('la migración se puede correr dos veces', async () => {
    await migration.up(getClient());
    await migration.up(getClient());
    await homeMigration.up(getClient());
    await homeMigration.up(getClient());
    await targetMigration.up(getClient());
    await targetMigration.up(getClient());
  });
});
