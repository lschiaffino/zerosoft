/**
 * Track: un label general vale para todo el workspace, así que un invitado de
 * Track no lo crea: ni desde Labels, ni nombrando uno nuevo en un issue (usa
 * los que ya hay). Un miembro y el owner sí. Datos inventados.
 */
import { describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { realUserId, type SessionUser } from '@/lib/session';
import type { UserRow } from '@/lib/db';
import { addMember, createTeam } from '@/lib/teams';
import { createIssue, createProject, getIssue, updateIssue } from '@/lib/track-data';
import { runAsTrackViewer, setGuest } from '@/lib/track-access';
import { canCreateWorkspaceLabels, createLabel, listLabels, trackWorkspaceId } from '@/lib/track-labels';
import { makeUser } from './helpers';

const session = vi.hoisted(() => ({ user: null as SessionUser | null }));
vi.mock('@/lib/session', async (orig) => ({ ...((await orig()) as object), getCurrentUser: async () => session.user }));

const labelsRoute = await import('@/app/api/track/labels/route');

async function setup(label: string) {
  const owner = await makeUser(`${label}-owner`);
  const dev = await makeUser(`${label}-dev`);
  const guest = await makeUser(`${label}-guest`);
  const team = await createTeam(owner.id, 'Acme');
  for (const u of [dev, guest]) await addMember(team.id, u.id, 'member');
  const a = await createProject(owner.id, team.id, { name: 'Alpha', slug: `l${crypto.randomUUID().slice(0, 5)}` });
  await setGuest(team.id, guest.email, [a.id], owner.id);
  const ws = trackWorkspaceId(team.id, owner.id);
  const as = (u: UserRow): SessionUser =>
    (u.id === owner.id ? { ...owner, team, role: 'owner', apps: '*' } : { ...owner, actingUser: u, team, role: 'member', apps: '*' }) as unknown as SessionUser;
  return { owner, dev, guest, team, a, ws, users: { owner: as(owner), dev: as(dev), guest: as(guest) } };
}

async function post(user: SessionUser, body: Record<string, unknown>): Promise<number> {
  session.user = user;
  const res = await runAsTrackViewer(realUserId(user), () => labelsRoute.POST(new NextRequest('http://x/api/track/labels', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })), 'app');
  return res!.status;
}

describe('labels generales: no los crea un invitado de Track', () => {
  it('desde Labels: el invitado 403; un miembro y el owner sí', async () => {
    const s = await setup('tgl-route');
    const name = () => `L${crypto.randomUUID().slice(0, 6)}`;
    expect(await post(s.users.guest, { name: name(), color: '#ff0000' })).toBe(403);
    expect(await post(s.users.dev, { name: name(), color: '#00ff00' })).toBe(201);
    expect(await post(s.users.owner, { name: name(), color: '#0000ff' })).toBe(201);
    expect(await canCreateWorkspaceLabels(s.ws, s.guest.id)).toBe(false);
    expect(await canCreateWorkspaceLabels(s.ws, s.dev.id)).toBe(true);
    // El selector no le ofrece "Crear" al invitado.
    session.user = s.users.guest;
    const list = await runAsTrackViewer(s.guest.id, () => labelsRoute.GET(new NextRequest('http://x/api/track/labels')), 'app');
    expect(((await list!.json()) as { canCreate: boolean }).canCreate).toBe(false);
  });

  it('por la API: el invitado no crea labels; un miembro sí', async () => {
    const s = await setup('tgl-api');
    const { apiCreateLabel } = await import('@/lib/track-api-ops');
    const ctx = (personId: string) => ({ auth: { user: s.owner, personId, role: 'member' }, via: 'api' }) as never;
    await expect(apiCreateLabel(ctx(s.guest.id), { name: `G${crypto.randomUUID().slice(0, 5)}`, projectId: s.a.id })).rejects.toMatchObject({ status: 403 });
    await expect(apiCreateLabel(ctx(s.dev.id), { name: `M${crypto.randomUUID().slice(0, 5)}`, projectId: s.a.id })).resolves.toMatchObject({ workspaceId: s.ws });
  });

  it('desde un issue: el invitado usa labels que existen; uno nuevo no se crea', async () => {
    const s = await setup('tgl-issue');
    const existing = await createLabel(s.ws, { name: 'Bug', color: '#ff0000' });
    if (!existing.ok) throw new Error('no se creó');
    const issue = await runAsTrackViewer(s.guest.id, () =>
      createIssue(s.a.id, s.guest.id, { title: 'From a guest', description: [], labels: [{ name: 'Bug' }, { name: 'zz-guest-new' }] } as never),
    );
    expect((await getIssue(issue.id))!.labels).toContain('Bug');
    expect((await listLabels(s.ws)).map((l) => l.name)).not.toContain('zz-guest-new');
    await runAsTrackViewer(s.guest.id, () => updateIssue(issue.id, { labels: [{ name: 'zz-guest-other' }] } as never, s.guest.id));
    expect((await listLabels(s.ws)).map((l) => l.name)).not.toContain('zz-guest-other');
    // Un miembro sí crea uno nuevo nombrándolo.
    await runAsTrackViewer(s.dev.id, () => updateIssue(issue.id, { labels: [{ name: 'zz-member-new' }] } as never, s.dev.id));
    expect((await listLabels(s.ws)).map((l) => l.name)).toContain('zz-member-new');
  });
});
