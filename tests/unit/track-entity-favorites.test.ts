import { describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { getDb } from '@/lib/db';
import { createPlan, deletePlan } from '@/lib/track-plans';
import { createInitiative } from '@/lib/track-initiatives';
import { createCycle, createProject } from '@/lib/track-data';
import { makeUser } from './helpers';

const session = vi.hoisted(() => ({ user: null as null | Record<string, unknown> }));
vi.mock('@/lib/session', () => ({
  getCurrentUser: async () => session.user,
  realUserId: (u: { id: string; actingUser?: { id: string } }) => u.actingUser?.id ?? u.id,
  isWorkspaceAdmin: (u: { role?: string }) => u.role === 'owner' || u.role === 'admin',
}));

const route = await import('@/app/api/track/favorites/route');

const put = (body: unknown) =>
  new NextRequest('http://localhost/api/track/favorites', {
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  }) as never;

async function list(): Promise<Array<{ kind: string; id: string; name: string }>> {
  const res = await route.GET();
  expect(res.status).toBe(200);
  return ((await res.json()) as { rows: Array<{ kind: string; id: string; name: string }> }).rows;
}

async function setup(label: string) {
  const u = await makeUser(label);
  const scope = { teamId: null, ownerId: u.id };
  const p = await createPlan(scope, u.id, { name: `${label} project`, status: 'in_progress' });
  if (!p.ok) throw new Error('plan');
  const ini = await createInitiative(scope, u.id, { name: `${label} initiative`, planIds: [] });
  return { u, plan: p.plan, ini };
}

describe('projects e initiatives favoritos', () => {
  it('marca y saca projects e initiatives, en el orden en que se marcaron', async () => {
    const { u, plan, ini } = await setup('fav-own');
    session.user = { id: u.id, team: null, role: 'owner' };
    expect(await list()).toEqual([]);

    let res = await route.PUT(put({ kind: 'initiative', id: ini.id, favorite: true }));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ favorite: true });
    await getDb().prepare('UPDATE track_entity_favorites SET created_at = ? WHERE entity_id = ?').run('2026-01-01T00:00:00.000Z', ini.id);
    res = await route.PUT(put({ kind: 'plan', id: plan.id, favorite: true }));
    expect(await res.json()).toEqual({ favorite: true });
    // Marcar dos veces no duplica.
    await route.PUT(put({ kind: 'plan', id: plan.id, favorite: true }));

    expect(await list()).toEqual([
      { kind: 'initiative', id: ini.id, name: ini.name, icon: null },
      { kind: 'plan', id: plan.id, name: plan.name, icon: null },
    ]);

    res = await route.PUT(put({ kind: 'initiative', id: ini.id, favorite: false }));
    expect(await res.json()).toEqual({ favorite: false });
    expect((await list()).map((f) => f.id)).toEqual([plan.id]);
  });

  it('son de cada persona: un compañero no ve los favoritos de otro', async () => {
    const { u, plan } = await setup('fav-mine');
    const mate = await makeUser('fav-mate');
    session.user = { id: u.id, team: null, role: 'owner' };
    await route.PUT(put({ kind: 'plan', id: plan.id, favorite: true }));
    // El compañero actúa en el mismo workspace (actingUser) y tiene su propia lista.
    session.user = { id: u.id, team: null, role: 'member', actingUser: { id: mate.id } };
    expect(await list()).toEqual([]);
  });

  it('otro workspace recibe 404 y nunca ve el project en su lista', async () => {
    const { plan, ini } = await setup('fav-victim');
    const stranger = await makeUser('fav-stranger');
    session.user = { id: stranger.id, team: null, role: 'owner' };
    expect((await route.PUT(put({ kind: 'plan', id: plan.id, favorite: true }))).status).toBe(404);
    expect((await route.PUT(put({ kind: 'initiative', id: ini.id, favorite: true }))).status).toBe(404);
    // Aunque la fila exista (un project que después cambió de manos), la lista no lo muestra.
    await getDb()
      .prepare('INSERT INTO track_entity_favorites (user_id, kind, entity_id, created_at) VALUES (?, ?, ?, ?)')
      .run(stranger.id, 'plan', plan.id, new Date().toISOString());
    expect(await list()).toEqual([]);
  });

  it('un project archivado o borrado sale de la lista', async () => {
    const { u, plan, ini } = await setup('fav-gone');
    session.user = { id: u.id, team: null, role: 'owner' };
    await route.PUT(put({ kind: 'plan', id: plan.id, favorite: true }));
    await route.PUT(put({ kind: 'initiative', id: ini.id, favorite: true }));
    await getDb().prepare('UPDATE track_plans SET archived_at = ? WHERE id = ?').run(new Date().toISOString(), plan.id);
    expect((await list()).map((f) => f.kind)).toEqual(['initiative']);
    await getDb().prepare('UPDATE track_plans SET archived_at = NULL WHERE id = ?').run(plan.id);
    expect(await list()).toHaveLength(2);
    await deletePlan(plan.id);
    expect((await list()).map((f) => f.kind)).toEqual(['initiative']);
  });

  it('cycles: con el nombre del team; un team privado o archivado los esconde', async () => {
    const owner = await makeUser('fav-cyc');
    const mate = await makeUser('fav-cyc-mate');
    const team = await createProject(owner.id, null, { name: 'Cyc team' } as Parameters<typeof createProject>[2]);
    const cycle = await createCycle(team.id, { name: 'Cycle 7', startAt: '2026-12-21', endAt: '2027-01-03' });
    session.user = { id: owner.id, team: null, role: 'owner' };
    expect(await (await route.PUT(put({ kind: 'cycle', id: cycle.id, favorite: true }))).json()).toEqual({ favorite: true });
    expect(await list()).toEqual([{ kind: 'cycle', id: cycle.id, name: 'Cycle 7', icon: null, team_name: 'Cyc team' }]);

    // Team privado: un compañero que no es miembro no puede marcarlo.
    await getDb().prepare("UPDATE track_projects SET visibility = 'private' WHERE id = ?").run(team.id);
    session.user = { id: owner.id, team: null, role: 'member', actingUser: { id: mate.id } };
    expect((await route.PUT(put({ kind: 'cycle', id: cycle.id, favorite: true }))).status).toBe(404);
    await getDb().prepare("UPDATE track_projects SET visibility = 'workspace' WHERE id = ?").run(team.id);

    // Team archivado: el cycle sale de la lista.
    session.user = { id: owner.id, team: null, role: 'owner' };
    await getDb().prepare("UPDATE track_projects SET status = 'archived' WHERE id = ?").run(team.id);
    expect(await list()).toEqual([]);
  });

  it('sin sesión 401 y con un cuerpo inválido 400', async () => {
    session.user = null;
    expect((await route.GET()).status).toBe(401);
    expect((await route.PUT(put({ kind: 'plan', id: 'x', favorite: true }))).status).toBe(401);
    const u = await makeUser('fav-bad');
    session.user = { id: u.id, team: null, role: 'owner' };
    expect((await route.PUT(put({ kind: 'team', id: 'x', favorite: true }))).status).toBe(400);
    expect((await route.PUT(put({ kind: 'plan', id: 'x' }))).status).toBe(400);
    expect((await route.PUT(put({ kind: 'plan', id: 'missing', favorite: true }))).status).toBe(404);
  });
});
