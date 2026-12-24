import { describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { getDb } from '@/lib/db';
import { createPlan, deletePlan } from '@/lib/track-plans';
import { createInitiative } from '@/lib/track-initiatives';
import { createCycle, createIssue, createProject } from '@/lib/track-data';
import { createLabel, deleteLabel } from '@/lib/track-labels';
import { createDocPage } from '@/lib/docs';
import { createTeamspace } from '@/lib/docs-access';
import { makeUser } from './helpers';

const session = vi.hoisted(() => ({ user: null as null | Record<string, unknown> }));
vi.mock('@/lib/session', () => ({
  getCurrentUser: async () => session.user,
  realUserId: (u: { id: string; actingUser?: { id: string } }) => u.actingUser?.id ?? u.id,
  isWorkspaceAdmin: (u: { role?: string }) => u.role === 'owner' || u.role === 'admin',
}));

const route = await import('@/app/api/track/favorites/route');
const issuesRoute = await import('@/app/api/track/issues/route');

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

  it('labels: con su color; otro workspace, un team privado ajeno o borrarlo lo sacan', async () => {
    const owner = await makeUser('fav-lab');
    const mate = await makeUser('fav-lab-mate');
    const stranger = await makeUser('fav-lab-stranger');
    const made = await createLabel(owner.id, { name: 'Bug', color: '#eb5757' });
    if (!made.ok) throw new Error('label');
    const label = made.label;
    session.user = { id: owner.id, team: null, role: 'owner' };
    expect(await (await route.PUT(put({ kind: 'label', id: label.id, favorite: true }))).json()).toEqual({ favorite: true });
    expect(await list()).toEqual([{ kind: 'label', id: label.id, name: 'Bug', icon: null, color: '#eb5757' }]);

    // Otro workspace: 404.
    session.user = { id: stranger.id, team: null, role: 'owner' };
    expect((await route.PUT(put({ kind: 'label', id: label.id, favorite: true }))).status).toBe(404);

    // Label de un team privado: un compañero que no es miembro no lo ve.
    const team = await createProject(owner.id, null, { name: 'Lab team' } as Parameters<typeof createProject>[2]);
    const teamLabel = await createLabel(owner.id, { name: 'Team only', projectId: team.id });
    if (!teamLabel.ok) throw new Error('team label');
    await getDb().prepare("UPDATE track_projects SET visibility = 'private' WHERE id = ?").run(team.id);
    session.user = { id: owner.id, team: null, role: 'member', actingUser: { id: mate.id } };
    expect((await route.PUT(put({ kind: 'label', id: teamLabel.label.id, favorite: true }))).status).toBe(404);

    // Borrado: sale de la lista.
    session.user = { id: owner.id, team: null, role: 'owner' };
    await deleteLabel(owner.id, label.id);
    expect(await list()).toEqual([]);
  });

  it('?labelId= trae solo los issues con ese label (o alguno de la lista)', async () => {
    const owner = await makeUser('lab-list');
    const team = await createProject(owner.id, null, { name: 'Lab list' } as Parameters<typeof createProject>[2]);
    const a = await createLabel(owner.id, { name: 'Alpha' });
    const b = await createLabel(owner.id, { name: 'Beta' });
    if (!a.ok || !b.ok) throw new Error('labels');
    const withA = await createIssue(team.id, owner.id, { title: 'has alpha', labels: [{ id: a.label.id }] } as Parameters<typeof createIssue>[2]);
    const withB = await createIssue(team.id, owner.id, { title: 'has beta', labels: [{ id: b.label.id }] } as Parameters<typeof createIssue>[2]);
    await createIssue(team.id, owner.id, { title: 'no label' } as Parameters<typeof createIssue>[2]);
    session.user = { id: owner.id, team: null, role: 'owner' };
    const ids = async (q: string) => {
      const res = await issuesRoute.GET(new NextRequest(`http://localhost/api/track/issues?${q}`) as never);
      expect(res.status).toBe(200);
      return ((await res.json()) as { rows: Array<{ id: string }> }).rows.map((r) => r.id).sort();
    };
    expect(await ids(`labelId=${a.label.id}`)).toEqual([withA.id]);
    expect(await ids(`labelId=${a.label.id},${b.label.id}`)).toEqual([withA.id, withB.id].sort());
    expect(await ids(`labelId=${a.label.id}&projectId=${team.id}`)).toEqual([withA.id]);
  });

  it('documentos: la estrella los suma si la persona abre la página en Docs; archivados salen', async () => {
    const owner = await makeUser('fav-doc');
    const mate = await makeUser('fav-doc-mate');
    const stranger = await makeUser('fav-doc-stranger');
    const spec = await createDocPage(owner.id, { title: 'Spec' });
    const untitled = await createDocPage(owner.id, { title: '' });
    const ts = await createTeamspace(owner.id, owner.id, { name: 'Leadership', access: 'private' });
    const secret = await createDocPage(owner.id, { title: 'Comp plan', teamspace_id: ts.id });
    const foreign = await createDocPage(stranger.id, { title: 'Theirs' });
    await getDb().prepare('UPDATE docs_pages SET published = 1 WHERE id = ?').run(foreign.id);

    session.user = { id: owner.id, team: null, role: 'owner' };
    expect(await (await route.PUT(put({ kind: 'doc', id: spec.id, favorite: true }))).json()).toEqual({ favorite: true });
    await route.PUT(put({ kind: 'doc', id: untitled.id, favorite: true }));
    // De otro workspace, aunque esté publicada: 404.
    expect((await route.PUT(put({ kind: 'doc', id: foreign.id, favorite: true }))).status).toBe(404);
    expect((await route.PUT(put({ kind: 'doc', id: 'missing', favorite: true }))).status).toBe(404);
    // Marcados en el mismo milisegundo: el orden no importa acá.
    const rows = await list();
    expect(rows).toHaveLength(2);
    expect(rows.find((f) => f.id === untitled.id)).toMatchObject({ kind: 'doc', name: '' });
    // El ícono de la página no viaja (puede ser una imagen subida).
    expect(rows.find((f) => f.id === spec.id)).toEqual({ kind: 'doc', id: spec.id, name: 'Spec', icon: null });

    // Un teamspace privado: el dueño la marca, un miembro que no está en el teamspace no.
    expect((await route.PUT(put({ kind: 'doc', id: secret.id, favorite: true }))).status).toBe(200);
    session.user = { id: owner.id, team: null, role: 'member', actingUser: { id: mate.id } };
    expect((await route.PUT(put({ kind: 'doc', id: secret.id, favorite: true }))).status).toBe(404);
    expect((await route.PUT(put({ kind: 'doc', id: spec.id, favorite: true }))).status).toBe(200);
    expect((await list()).map((f) => f.id)).toEqual([spec.id]);

    // Archivada: sale de la lista.
    session.user = { id: owner.id, team: null, role: 'owner' };
    await getDb().prepare('UPDATE docs_pages SET archived = 1 WHERE id = ?').run(spec.id);
    expect((await list()).map((f) => f.id).sort()).toEqual([untitled.id, secret.id].sort());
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
