/**
 * Track: el repo de GitHub Issues que entra a un team es del workspace (la
 * instalación ve todos sus repos), así que solo lo eligen, cambian o sacan los
 * admins. El dueño de un team (también el que lo creó recién) maneja las
 * reglas de status y el repo queda como está. Miradas: anónimo, miembro común,
 * dueño del team y admin. Datos inventados.
 */
import { describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { realUserId, type SessionUser } from '@/lib/session';
import type { UserRow } from '@/lib/db';
import { addMember, createTeam } from '@/lib/teams';
import { createProject, listStatuses } from '@/lib/track-data';
import { runAsTrackViewer } from '@/lib/track-access';
import { setTeamRole } from '@/lib/track-team-roles';
import { githubSyncRepoOf } from '@/lib/track-github';
import { makeUser } from './helpers';

const session = vi.hoisted(() => ({ user: null as SessionUser | null }));
vi.mock('@/lib/session', async (orig) => ({ ...((await orig()) as object), getCurrentUser: async () => session.user }));

const rulesRoute = await import('@/app/api/track/github/rules/route');
const projectsRoute = await import('@/app/api/track/projects/route');

const req = (url: string, method: string, body: unknown) =>
  new NextRequest(`http://x${url}`, { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });

async function setup(label: string) {
  const owner = await makeUser(`${label}-owner`);
  const lead = await makeUser(`${label}-lead`);
  const dev = await makeUser(`${label}-dev`);
  const team = await createTeam(owner.id, 'Acme');
  for (const u of [lead, dev]) await addMember(team.id, u.id, 'member');
  const a = await createProject(owner.id, team.id, { name: 'Alpha', slug: `g${crypto.randomUUID().slice(0, 5)}` });
  await setTeamRole(a.id, lead.id, 'owner', owner.id);
  const as = (u: UserRow): SessionUser =>
    (u.id === owner.id ? { ...owner, team, role: 'owner', apps: '*' } : { ...owner, actingUser: u, team, role: 'member', apps: '*' }) as unknown as SessionUser;
  return { owner, lead, dev, team, a, users: { admin: as(owner), lead: as(lead), dev: as(dev) } };
}

async function call(user: SessionUser | null, run: () => Promise<Response | undefined>): Promise<number> {
  session.user = user;
  const res = user ? await runAsTrackViewer(realUserId(user), run, 'app') : await run();
  if (!res) throw new Error('la ruta no respondió');
  return res.status;
}
const put = (body: Record<string, unknown>) => () => rulesRoute.PUT(req('/api/track/github/rules', 'PUT', body));

describe('GitHub Issues de un team: el repo es de los admins', () => {
  it('anónimo 401; miembro común 403; el dueño no elige ni cambia el repo', async () => {
    const s = await setup('tgh-owner');
    expect(await call(null, put({ projectId: s.a.id, syncRepo: 'acme/private' }))).toBe(401);
    expect(await call(s.users.dev, put({ projectId: s.a.id, syncRepo: 'acme/private' }))).toBe(403);
    expect(await call(s.users.lead, put({ projectId: s.a.id, syncRepo: 'acme/private' }))).toBe(403);
    expect(await githubSyncRepoOf(s.a.id)).toBeNull();
    // El admin lo elige; el dueño cambia las reglas de status y el repo queda.
    expect(await call(s.users.admin, put({ projectId: s.a.id, syncRepo: 'acme/app' }))).toBe(200);
    const done = (await listStatuses(s.a.id)).find((st) => st.category === 'done')!;
    expect(await call(s.users.lead, put({ projectId: s.a.id, onMerge: done.id, syncRepo: null }))).toBe(200);
    expect(await githubSyncRepoOf(s.a.id)).toBe('acme/app');
    expect(await call(s.users.lead, put({ projectId: s.a.id, onMerge: done.id, syncRepo: 'acme/other' }))).toBe(403);
    expect(await call(s.users.lead, put({ projectId: s.a.id, reset: true }))).toBe(200);
    expect(await githubSyncRepoOf(s.a.id)).toBe('acme/app');
    // El admin lo saca.
    expect(await call(s.users.admin, put({ projectId: s.a.id, reset: true }))).toBe(200);
    expect(await githubSyncRepoOf(s.a.id)).toBeNull();
  });

  it('quien crea un team (y queda como dueño) tampoco puede traer un repo', async () => {
    const s = await setup('tgh-new');
    session.user = s.users.dev;
    const created = await runAsTrackViewer(s.dev.id, () => projectsRoute.POST(req('/api/track/projects', 'POST', { name: 'Mine', slug: `m${crypto.randomUUID().slice(0, 5)}` })), 'app');
    expect(created!.status).toBe(201);
    const mine = (await created!.json()) as { id: string };
    expect(await call(s.users.dev, put({ projectId: mine.id, syncRepo: 'acme/private' }))).toBe(403);
    expect(await githubSyncRepoOf(mine.id)).toBeNull();
  });
});
