/**
 * Track — roles por team, tres chequeos más:
 * - un invitado de Track no maneja nada del team, ni las áreas que el dueño
 *   abrió a los miembros;
 * - un label de team solo se crea en un team que la persona ve (un privado
 *   ajeno cuenta como inexistente);
 * - una regla de triage solo manda issues a un team que quien la arma ve.
 * Miradas: miembro común, invitado, dueño del team, dueño que no ve el team
 * privado y admin. Datos inventados.
 */
import { describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { realUserId, type SessionUser } from '@/lib/session';
import type { UserRow } from '@/lib/db';
import { addMember, createTeam } from '@/lib/teams';
import { createIssue, createProject, getIssue, getProject, updateProject } from '@/lib/track-data';
import { addProjectAccess, removeProjectAccess, runAsTrackViewer, setGuest, setProjectVisibility } from '@/lib/track-access';
import { setTeamPermissions, setTeamRole, teamCapabilities, DEFAULT_TEAM_PERMISSIONS } from '@/lib/track-team-roles';
import { makeUser } from './helpers';

const session = vi.hoisted(() => ({ user: null as SessionUser | null }));
vi.mock('@/lib/session', async (orig) => ({ ...((await orig()) as object), getCurrentUser: async () => session.user }));

const labelsRoute = await import('@/app/api/track/labels/route');
const triageRulesRoute = await import('@/lib/routes/track/projects/[id]/triage-rules/route');
const triageRuleRoute = await import('@/lib/routes/track/triage-rules/[id]/route');

const req = (url: string, method: string, body: unknown) =>
  new NextRequest(`http://x${url}`, { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
const p = (id: string) => ({ params: Promise.resolve({ id }) });

async function setup(label: string) {
  const owner = await makeUser(`${label}-owner`);
  const lead = await makeUser(`${label}-lead`);
  const guest = await makeUser(`${label}-guest`);
  const insider = await makeUser(`${label}-insider`);
  const team = await createTeam(owner.id, 'Acme');
  for (const u of [lead, guest, insider]) await addMember(team.id, u.id, 'member');
  const slug = () => `g${crypto.randomUUID().slice(0, 5)}`;
  const a = await createProject(owner.id, team.id, { name: 'Alpha', slug: slug() });
  const secret = await createProject(owner.id, team.id, { name: 'Secret', slug: slug() });
  await setProjectVisibility(secret.id, 'private', owner.id);
  await addProjectAccess(secret.id, insider.id, owner.id);
  await setTeamRole(a.id, lead.id, 'owner', owner.id);
  await setTeamRole(a.id, insider.id, 'owner', owner.id);
  await setGuest(team.id, guest.email, [a.id], owner.id);
  const as = (u: UserRow): SessionUser =>
    (u.id === owner.id ? { ...owner, team, role: 'owner', apps: '*' } : { ...owner, actingUser: u, team, role: 'member', apps: '*' }) as unknown as SessionUser;
  return { owner, lead, guest, insider, team, a, secret, users: { admin: as(owner), lead: as(lead), guest: as(guest), insider: as(insider) } };
}

async function call(user: SessionUser, run: () => Promise<Response | undefined>): Promise<{ status: number; body: Record<string, unknown> }> {
  session.user = user;
  const res = await runAsTrackViewer(realUserId(user), run, 'app');
  if (!res) throw new Error('la ruta no respondió');
  return { status: res.status, body: (await res.json().catch(() => ({}))) as Record<string, unknown> };
}

describe('roles por team: invitados, labels y reglas de triage', () => {
  it('un invitado no maneja las áreas abiertas a los miembros; un miembro sí', async () => {
    const s = await setup('tg-guest');
    await setTeamPermissions(s.a.id, { ...DEFAULT_TEAM_PERMISSIONS, labels: 'members', settings: 'members', templates: 'members', members: 'members' });
    const a = (await getProject(s.a.id))!;
    const guest = await teamCapabilities(a, s.guest.id, false);
    expect(guest).toMatchObject({ owner: false, settings: false, labels: false, templates: false, members: false });
    const dev = await makeUser('tg-guest-dev');
    await addMember(s.team.id, dev.id, 'member');
    expect(await teamCapabilities(a, dev.id, false)).toMatchObject({ owner: false, labels: true, members: true });
    const res = await call(s.users.guest, () => labelsRoute.POST(req('/api/track/labels', 'POST', { name: `L${crypto.randomUUID().slice(0, 4)}`, color: '#ff0000', projectId: s.a.id })));
    expect(res.status).toBe(403);
  });

  it('labels: un team privado que no ve responde como inexistente, aunque esté abierto a los miembros', async () => {
    const s = await setup('tg-label');
    await setTeamPermissions(s.secret.id, { ...DEFAULT_TEAM_PERMISSIONS, labels: 'members' });
    const body = () => ({ name: `L${crypto.randomUUID().slice(0, 4)}`, color: '#00ff00', projectId: s.secret.id });
    const lead = await call(s.users.lead, () => labelsRoute.POST(req('/api/track/labels', 'POST', body())));
    expect(lead.status).toBe(400);
    expect(lead.body).toMatchObject({ error: 'invalid_project' });
    expect((await call(s.users.lead, () => labelsRoute.POST(req('/api/track/labels', 'POST', { ...body(), projectId: 'nope' })))).body).toMatchObject({ error: 'invalid_project' });
    expect((await call(s.users.insider, () => labelsRoute.POST(req('/api/track/labels', 'POST', body())))).status).toBe(201);
  });

  it('triage: una regla no manda issues a un team privado que quien la arma no ve', async () => {
    const s = await setup('tg-triage');
    const rule = (moveToProjectId: string) => ({ name: 'Route', conditions: [], actions: { moveToProjectId } });
    const denied = await call(s.users.lead, () => triageRulesRoute.POST(req('/x', 'POST', rule(s.secret.id)), p(s.a.id)));
    expect(denied.status).toBe(400);
    expect(denied.body).toMatchObject({ error: 'invalid_team' });
    // Quien ve el team privado sí; y al editar la regla tampoco se puede apuntar a uno que no ve.
    const ok = await call(s.users.insider, () => triageRulesRoute.POST(req('/x', 'POST', rule(s.secret.id)), p(s.a.id)));
    expect(ok.status).toBe(201);
    const other = await createProject(s.owner.id, s.team.id, { name: 'Gamma', slug: `g${crypto.randomUUID().slice(0, 5)}` });
    const created = await call(s.users.lead, () => triageRulesRoute.POST(req('/x', 'POST', rule(other.id)), p(s.a.id)));
    expect(created.status).toBe(201);
    const ruleId = String(created.body.id);
    const patch = await call(s.users.lead, () => triageRuleRoute.PATCH(req('/x', 'PATCH', { actions: { moveToProjectId: s.secret.id } }), p(ruleId)));
    expect(patch.status).toBe(400);
  });

  it('triage: si quien armó la regla pierde el acceso al team privado, la regla ya no manda issues ahí', async () => {
    const s = await setup('tg-triage-run');
    await updateProject(s.a.id, { triageEnabled: true });
    await updateProject(s.secret.id, { triageEnabled: true });
    const ok = await call(s.users.insider, () => triageRulesRoute.POST(req('/x', 'POST', { name: 'To secret', conditions: [], actions: { moveToProjectId: s.secret.id } }), p(s.a.id)));
    expect(ok.status).toBe(201);
    const first = await createIssue(s.a.id, s.owner.id, { title: 'Goes there', description: [] }, { source: 'chat' });
    expect((await getIssue(first.id))!.project_id).toBe(s.secret.id);
    await removeProjectAccess(s.secret.id, s.insider.id);
    const second = await createIssue(s.a.id, s.owner.id, { title: 'Stays here', description: [] }, { source: 'chat' });
    expect((await getIssue(second.id))!.project_id).toBe(s.a.id);
  });
});
