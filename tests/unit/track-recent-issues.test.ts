import { describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { getDb } from '@/lib/db';
import { addMember, createTeam } from '@/lib/teams';
import { createIssue, createProject } from '@/lib/track-data';
import { mergeRecentIds, recentIds, RECENT_ISSUES_MAX } from '@/lib/track-recent';
import { mergeLocal, parseLocalRecent, pushRecent } from '@/components/track/recentIssues';
import { makeUser } from './helpers';

/**
 * Vistos hace poco (Track › Search): la lista vive en el servidor por persona y workspace; devuelve solo los issues
 * que la persona puede ver ahora, el último primero. Ni otro workspace, ni un team privado ajeno, ni archivados.
 */

const session = vi.hoisted(() => ({ user: null as null | Record<string, unknown> }));
vi.mock('@/lib/session', () => ({
  getCurrentUser: async () => session.user,
  realUserId: (u: { id: string; actingUser?: { id: string } }) => u.actingUser?.id ?? u.id,
  isWorkspaceAdmin: (u: { role?: string }) => u.role === 'owner' || u.role === 'admin',
}));

const route = await import('@/app/api/track/issues/recent/route');
const get = async (ids: string[]) => {
  const res = await route.GET(new NextRequest(`http://x/api/track/issues/recent?ids=${encodeURIComponent(ids.join(','))}`) as never);
  return { status: res.status, rows: res.status === 200 ? ((await res.json()) as { rows: Array<{ id: string; title: string; team_name: string }> }).rows : [] };
};
const post = async (id: unknown) =>
  (await route.POST(new NextRequest('http://x/api/track/issues/recent', { method: 'POST', body: JSON.stringify({ id }) }) as never)).status;
const postMany = async (ids: unknown[]) =>
  (await route.POST(new NextRequest('http://x/api/track/issues/recent', { method: 'POST', body: JSON.stringify({ ids }) }) as never)).status;
const del = async () => (await route.DELETE()).status;
const uid = () => crypto.randomUUID().slice(0, 6);

async function setup() {
  const owner = await makeUser('tri-own');
  const member = await makeUser('tri-mem');
  const team = await createTeam(owner.id, 'Recent');
  await addMember(team.id, member.id);
  const open = await createProject(owner.id, team.id, { name: 'Open', slug: `tro-${uid()}` });
  const secret = await createProject(owner.id, team.id, { name: 'Secret', slug: `trs-${uid()}` });
  const db = getDb();
  await db.prepare("UPDATE track_projects SET visibility = 'private' WHERE id = ?").run(secret.id);
  await db.prepare('INSERT OR IGNORE INTO track_project_access (project_id, user_id) VALUES (?, ?)').run(secret.id, owner.id);
  const a = await createIssue(open.id, owner.id, { title: 'First' }, { source: 'app' });
  const b = await createIssue(open.id, owner.id, { title: 'Second' }, { source: 'app' });
  const hidden = await createIssue(secret.id, owner.id, { title: 'Hidden' }, { source: 'app' });
  return { owner, member, team, a, b, hidden };
}

describe('Track: vistos hace poco', () => {
  it('parseLocalRecent lee la lista vieja del navegador sin romperse', () => {
    expect(parseLocalRecent('["b","a"]')).toEqual(['b', 'a']);
    expect(parseLocalRecent(null)).toEqual([]);
    expect(parseLocalRecent('no json')).toEqual([]);
    expect(parseLocalRecent('{"a":1}')).toEqual([]);
    expect(parseLocalRecent(JSON.stringify(['a', 3, '', 'x'.repeat(65), 'b']))).toEqual(['a', 'b']);
    expect(parseLocalRecent(JSON.stringify(Array.from({ length: 30 }, (_, i) => `i${i}`)))).toHaveLength(12);
  });

  it('la cola del navegador: lo último al frente, sin repetir y con tope', () => {
    expect(pushRecent(['a', 'b'], 'b')).toEqual(['b', 'a']);
    expect(pushRecent(['a'], '')).toEqual(['a']);
    expect(pushRecent(Array.from({ length: 12 }, (_, i) => `x${i}`), 'y')).toHaveLength(12);
    expect(mergeLocal(['c', 'a'], ['a', 'b'])).toEqual(['c', 'a', 'b']);
  });

  it('recentIds limpia vacíos y repetidos y corta en el tope', () => {
    expect(recentIds(' a, ,b,a ')).toEqual(['a', 'b']);
    expect(recentIds(null)).toEqual([]);
    expect(recentIds(Array.from({ length: 40 }, (_, i) => `x${i}`).join(','))).toHaveLength(RECENT_ISSUES_MAX);
  });

  it('sin sesión 401; con sesión, los issues en el orden pedido', async () => {
    const s = await setup();
    session.user = null;
    expect((await get([s.a.id])).status).toBe(401);
    session.user = { ...s.owner, team: s.team, role: 'owner' };
    const res = await get([s.b.id, 'no-such-id', s.a.id]);
    expect(res.rows.map((r) => r.title)).toEqual(['Second', 'First']);
    expect(res.rows[0].team_name).toBe('Open');
  });

  it('no devuelve issues de un team privado ajeno, de otro workspace ni archivados', async () => {
    const s = await setup();
    // Quien entra al team privado lo ve.
    session.user = { ...s.owner, team: s.team, role: 'owner' };
    expect((await get([s.hidden.id])).rows).toHaveLength(1);
    // Un miembro que no entra, no: ni el título.
    session.user = { ...s.member, team: s.team, role: 'member' };
    expect((await get([s.hidden.id, s.a.id])).rows.map((r) => r.title)).toEqual(['First']);
    // Otro workspace, con los IDs en la mano: nada.
    const outsider = await makeUser('tri-out');
    const other = await createTeam(outsider.id, 'Elsewhere');
    session.user = { ...outsider, team: other, role: 'owner' };
    expect((await get([s.a.id, s.b.id, s.hidden.id])).rows).toEqual([]);
    // Archivado: sale de la lista.
    await getDb().prepare("UPDATE track_issues SET archived_at = datetime('now') WHERE id = ?").run(s.a.id);
    session.user = { ...s.owner, team: s.team, role: 'owner' };
    expect((await get([s.a.id, s.b.id])).rows.map((r) => r.title)).toEqual(['Second']);
  });

  it('mergeRecentIds: los del servidor primero, después los del navegador que falten, con tope', () => {
    expect(mergeRecentIds(['b', 'a'], ['a', 'c', ''])).toEqual(['b', 'a', 'c']);
    expect(mergeRecentIds([], [])).toEqual([]);
    const many = Array.from({ length: 30 }, (_, i) => `x${i}`);
    expect(mergeRecentIds(many, ['y'])).toHaveLength(RECENT_ISSUES_MAX);
  });

  it('abrir un issue lo guarda en el servidor: sigue a la persona sin IDs del navegador, y Clear lo borra', async () => {
    const s = await setup();
    session.user = null;
    expect(await post(s.a.id)).toBe(401);
    expect(await del()).toBe(401);
    session.user = { ...s.owner, team: s.team, role: 'owner' };
    expect(await post(s.a.id)).toBe(200);
    expect(await post(s.b.id)).toBe(200);
    // Otro dispositivo: sin IDs en el pedido, igual vienen, el último primero.
    expect((await get([])).rows.map((r) => r.title)).toEqual(['Second', 'First']);
    // Volver a abrir el primero lo sube, sin repetirse; los del navegador que falten van detrás.
    expect(await post(s.a.id)).toBe(200);
    expect((await get([s.hidden.id, s.b.id])).rows.map((r) => r.title)).toEqual(['First', 'Second', 'Hidden']);
    // Las de otra persona del mismo workspace no se mezclan.
    session.user = { ...s.member, team: s.team, role: 'member' };
    expect((await get([])).rows).toEqual([]);
    session.user = { ...s.owner, team: s.team, role: 'owner' };
    expect(await del()).toBe(200);
    expect((await get([])).rows).toEqual([]);
  });

  it('no anota lo que la persona no ve, ni basura; y recorta a las más nuevas', async () => {
    const s = await setup();
    // Un team privado ajeno o un id inventado: 404 y sin rastro.
    session.user = { ...s.member, team: s.team, role: 'member' };
    expect(await post(s.hidden.id)).toBe(404);
    expect(await post('no-such-id')).toBe(404);
    expect(await post('')).toBe(404);
    expect(await post(42)).toBe(404);
    expect(await post('x'.repeat(200))).toBe(404);
    const stored = await getDb().prepare('SELECT COUNT(*) AS n FROM track_recent_views WHERE user_id = ?').get(s.member.id) as { n: number };
    expect(stored.n).toBe(0);
    // Otro workspace con el id en la mano: tampoco.
    const outsider = await makeUser('tri-out2');
    const other = await createTeam(outsider.id, 'Elsewhere 2');
    session.user = { ...outsider, team: other, role: 'owner' };
    expect(await post(s.a.id)).toBe(404);
    // Tope: quedan las últimas RECENT_ISSUES_MAX.
    session.user = { ...s.owner, team: s.team, role: 'owner' };
    const open = await createProject(s.owner.id, s.team.id, { name: 'Many', slug: `trm-${uid()}` });
    const made: string[] = [];
    for (let i = 0; i < RECENT_ISSUES_MAX + 2; i++) {
      const it = await createIssue(open.id, s.owner.id, { title: `N${i}` }, { source: 'app' });
      made.push(it.id);
      expect(await post(it.id)).toBe(200);
    }
    const left = (await getDb().prepare('SELECT issue_id FROM track_recent_views WHERE user_id = ? AND workspace = ?').all(s.owner.id, s.team.id)) as Array<{ issue_id: string }>;
    expect(left).toHaveLength(RECENT_ISSUES_MAX);
    expect(left.map((r) => r.issue_id)).not.toContain(made[0]);
    const rows = (await get([])).rows;
    expect(rows[0].title).toBe(`N${RECENT_ISSUES_MAX + 1}`);
  });

  it('quien actúa en el workspace de otro tiene su propia lista, no la del dueño', async () => {
    const s = await setup();
    // La sesión de un miembro que actúa en un workspace ajeno: id del dueño, actingUser la persona real.
    session.user = { ...s.owner, team: s.team, role: 'member', actingUser: s.member };
    expect(await post(s.a.id)).toBe(200);
    expect((await get([])).rows.map((r) => r.title)).toEqual(['First']);
    const mine = (await getDb().prepare('SELECT user_id FROM track_recent_views WHERE issue_id = ?').all(s.a.id)) as Array<{ user_id: string }>;
    expect(mine.map((r) => r.user_id)).toEqual([s.member.id]);
    // El dueño, en su sesión, no la ve; y su Borrar no toca la del miembro.
    session.user = { ...s.owner, team: s.team, role: 'owner' };
    expect((await get([])).rows).toEqual([]);
    expect(await del()).toBe(200);
    session.user = { ...s.owner, team: s.team, role: 'member', actingUser: s.member };
    expect((await get([])).rows.map((r) => r.title)).toEqual(['First']);
  });

  it('una tanda se anota de una vez, en orden; y si el orden ya es ese no escribe', async () => {
    const s = await setup();
    session.user = { ...s.owner, team: s.team, role: 'owner' };
    expect(await postMany([s.a.id, s.b.id, 42, 'no-such-id'])).toBe(200);
    expect((await get([])).rows.map((r) => r.title)).toEqual(['First', 'Second']);
    const at = async () =>
      ((await getDb().prepare('SELECT issue_id, viewed_at FROM track_recent_views WHERE user_id = ? ORDER BY issue_id').all(s.owner.id)) as Array<{ viewed_at: string }>).map((r) => r.viewed_at);
    const before = await at();
    await new Promise((r) => setTimeout(r, 5));
    // Recargar el mismo issue (o reenviar la misma tanda): ninguna fila escrita.
    expect(await postMany([s.a.id])).toBe(200);
    expect(await postMany([s.a.id, s.b.id])).toBe(200);
    expect(await at()).toEqual(before);
    // Cambia el orden: ahora sí.
    expect(await postMany([s.b.id])).toBe(200);
    expect(await at()).not.toEqual(before);
    expect((await get([])).rows.map((r) => r.title)).toEqual(['Second', 'First']);
    expect(await postMany([])).toBe(404);
  });
});
