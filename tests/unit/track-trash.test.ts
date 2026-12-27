import { describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { getDb } from '@/lib/db';
import { addMember, createTeam } from '@/lib/teams';
import { createIssue, createIssueComment, createProject, deleteIssueTree, getIssue, listAllIssues, listIssueChildren, listIssueComments, listIssues } from '@/lib/track-data';
import { purgeExpiredIssues, restoreDeletedIssue, TRASH_DAYS } from '@/lib/track-trash';
import { runHousekeeping } from '@/lib/track-housekeeping';
import { findDeletedIssue } from '@/lib/track-trash-lookup';
import { searchApps } from '@/lib/app-search';
import { makeUser } from './helpers';

/**
 * "Borrados hace poco": un issue borrado deja de salir en todos lados, queda 30 días en la papelera de su team,
 * se restaura con sus sub-issues y comentarios, y se va del todo a mano o a los 30 días. La papelera de un team
 * privado no la ve ni la toca quien no es miembro, aunque sea admin del workspace.
 */

const session = vi.hoisted(() => ({ user: null as null | Record<string, unknown> }));
vi.mock('@/lib/session', () => ({
  getCurrentUser: async () => session.user,
  realUserId: (u: { id: string; actingUser?: { id: string } }) => u.actingUser?.id ?? u.id,
  isWorkspaceAdmin: (u: { role?: string }) => u.role === 'owner' || u.role === 'admin',
}));

const route = await import('@/lib/routes/track/projects/[id]/deleted-issues/route');
const props = (id: string) => ({ params: Promise.resolve({ id }) });
/** Los handlers siempre contestan; el tipo deja pasar undefined por cómo se arma `load`. */
async function res(p: Promise<Response | undefined>): Promise<Response> {
  const r = await p;
  if (!r) throw new Error('sin respuesta');
  return r;
}
const list = (id: string) => res(route.GET(new NextRequest(`http://x/api/track/projects/${id}/deleted-issues`), props(id)));
const restore = (id: string, issueId: string) =>
  res(route.POST(new NextRequest(`http://x/api/track/projects/${id}/deleted-issues`, { method: 'POST', body: JSON.stringify({ issueId }) }), props(id)));
const purge = (id: string, issueId: string) =>
  res(route.DELETE(new NextRequest(`http://x/api/track/projects/${id}/deleted-issues?issueId=${issueId}`, { method: 'DELETE' }), props(id)));
const uid = () => crypto.randomUUID().slice(0, 6);
const DAY = 86_400_000;

async function setup() {
  const owner = await makeUser('trs-own');
  const admin = await makeUser('trs-adm');
  const member = await makeUser('trs-mem');
  const outsider = await makeUser('trs-out');
  const team = await createTeam(owner.id, 'Trash');
  await addMember(team.id, admin.id);
  await addMember(team.id, member.id);
  const otherTeam = await createTeam(outsider.id, 'Other');
  const open = await createProject(owner.id, team.id, { name: 'Open', slug: `tro-${uid()}` });
  const secret = await createProject(owner.id, team.id, { name: 'Secret', slug: `trs-${uid()}` });
  const db = getDb();
  await db.prepare("UPDATE track_projects SET visibility = 'private' WHERE id = ?").run(secret.id);
  await db.prepare('INSERT OR IGNORE INTO track_project_access (project_id, user_id) VALUES (?, ?)').run(secret.id, owner.id);
  session.user = { ...owner, team, role: 'owner' };
  const parent = await createIssue(open.id, owner.id, { title: `Parent ${uid()}` }, { source: 'app' });
  const child = await createIssue(open.id, owner.id, { title: `Child ${uid()}`, parentId: parent.id }, { source: 'app' });
  const other = await createIssue(open.id, owner.id, { title: `Stays ${uid()}` }, { source: 'app' });
  const hidden = await createIssue(secret.id, owner.id, { title: `Hidden ${uid()}` }, { source: 'app' });
  await createIssueComment(parent.id, owner.id, { body: 'A note to keep' } as never);
  const as = (u: { id: string }, role: string, t = team) => {
    session.user = { ...u, team: t, role };
  };
  return { owner, admin, member, outsider, team, otherTeam, open, secret, parent, child, other, hidden, as };
}

const deletedAt = async (id: string) =>
  ((await getDb().prepare('SELECT deleted_at FROM track_issues WHERE id = ?').get(id)) as { deleted_at: string | null } | undefined)?.deleted_at;
const exists = async (id: string) => Boolean(await getDb().prepare('SELECT 1 FROM track_issues WHERE id = ?').get(id));

describe('Track: borrar manda a la papelera', () => {
  it('el issue y sus sub-issues dejan de salir en la lista, la búsqueda, los hijos y por id; el resto sigue', async () => {
    const s = await setup();
    expect(await deleteIssueTree(s.parent.id)).toEqual(expect.arrayContaining([s.parent.id, s.child.id]));
    expect(await getIssue(s.parent.id)).toBeUndefined();
    expect(await getIssue(s.child.id)).toBeUndefined();
    expect(await listIssueChildren(s.parent.id)).toEqual([]);
    const inTeam = (await listIssues(s.open.id, {})).rows.map((r) => r.id);
    expect(inTeam).toContain(s.other.id);
    expect(inTeam).not.toContain(s.parent.id);
    expect(inTeam).not.toContain(s.child.id);
    const all = await listAllIssues(s.team.id, s.owner.id, {});
    expect(all.rows.map((r) => r.id)).not.toContain(s.parent.id);
    expect(all.total).toBe((await listIssues(s.open.id, {})).total + (await listIssues(s.secret.id, {})).total);
    // ⌘K y la búsqueda de la app.
    const hits = await searchApps({ ...s.owner, team: s.team, role: 'owner' } as never, s.parent.title.split(' ')[1]);
    expect(JSON.stringify(hits)).not.toContain(s.parent.id);
    // Siguen en la base, marcados juntos.
    expect(await deletedAt(s.parent.id)).toBeTruthy();
    expect(await deletedAt(s.child.id)).toBe(await deletedAt(s.parent.id));
    expect(await deletedAt(s.other.id)).toBeNull();
    // Borrar dos veces no hace nada.
    expect(await deleteIssueTree(s.parent.id)).toEqual([]);
  });

  it('el identificador de un issue borrado no se vuelve a usar', async () => {
    const s = await setup();
    const last = await createIssue(s.open.id, s.owner.id, { title: 'Last' }, { source: 'app' });
    await deleteIssueTree(last.id);
    const next = await createIssue(s.open.id, s.owner.id, { title: 'Next' }, { source: 'app' });
    expect(next.identifier).not.toBe(last.identifier);
    expect(await restoreDeletedIssue(s.open.id, last.id)).toBe(1);
    expect((await getIssue(last.id))?.identifier).toBe(last.identifier);
  });

  it('la papelera lista un renglón por borrado, con sus sub-issues, y restaurar los trae de vuelta con sus comentarios', async () => {
    const s = await setup();
    await deleteIssueTree(s.parent.id);
    const listed = await list(s.open.id);
    expect(listed.status).toBe(200);
    const body = (await listed.json()) as { rows: Array<{ id: string; sub_issues: number; deleted_by_name: string | null; purge_at: string; deleted_at: string }>; total: number; days: number };
    expect(body.days).toBe(TRASH_DAYS);
    expect(body.total).toBe(1);
    expect(body.rows.map((r) => r.id)).toEqual([s.parent.id]);
    expect(body.rows[0].sub_issues).toBe(1);
    expect(body.rows[0].deleted_by_name).toBeTruthy();
    expect(new Date(body.rows[0].purge_at).getTime() - new Date(body.rows[0].deleted_at).getTime()).toBe(TRASH_DAYS * DAY);

    // Un miembro común restaura.
    s.as(s.member, 'member');
    const back = await restore(s.open.id, s.parent.id);
    expect(back.status).toBe(200);
    expect(((await back.json()) as { restored: number }).restored).toBe(2);
    expect((await getIssue(s.parent.id))?.title).toBe(s.parent.title);
    expect((await listIssueChildren(s.parent.id)).map((c) => c.id)).toEqual([s.child.id]);
    expect((await listIssueComments(s.parent.id)).map((c) => c.body)).toContain('A note to keep');
    expect(((await (await list(s.open.id)).json()) as { total: number }).total).toBe(0);
    // Ya no está en la papelera: restaurar de nuevo es 404.
    expect((await restore(s.open.id, s.parent.id)).status).toBe(404);
  });

  it('un sub-issue borrado solo se restaura solo; uno que se fue con su padre no se restaura suelto', async () => {
    const s = await setup();
    await deleteIssueTree(s.child.id);
    expect(((await (await list(s.open.id)).json()) as { rows: Array<{ id: string }> }).rows.map((r) => r.id)).toEqual([s.child.id]);
    expect((await restore(s.open.id, s.child.id)).status).toBe(200);
    await deleteIssueTree(s.parent.id);
    expect((await restore(s.open.id, s.child.id)).status).toBe(404);
    expect(await getIssue(s.child.id)).toBeUndefined();
  });

  it('borrar del todo: solo owner o admin, y no vuelve', async () => {
    const s = await setup();
    await deleteIssueTree(s.parent.id);
    s.as(s.member, 'member');
    expect((await purge(s.open.id, s.parent.id)).status).toBe(403);
    expect(await exists(s.parent.id)).toBe(true);
    s.as(s.admin, 'admin');
    const gone = await purge(s.open.id, s.parent.id);
    expect(gone.status).toBe(200);
    expect(((await gone.json()) as { purged: number }).purged).toBe(2);
    expect(await exists(s.parent.id)).toBe(false);
    expect(await exists(s.child.id)).toBe(false);
    // Queda en el audit log quién lo borró del todo; el intento del miembro no dejó nada.
    const audit = (await getDb().prepare(`SELECT actor_id, entity_id, data FROM track_audit_log WHERE action = 'issue.purged'`).all()) as Array<{ actor_id: string; entity_id: string; data: string }>;
    expect(audit).toHaveLength(1);
    expect(audit[0]?.actor_id).toBe(s.admin.id);
    expect(audit[0]?.entity_id).toBe(s.parent.id);
    expect(JSON.parse(audit[0]?.data ?? '{}')).toEqual({ withSubIssues: 1 });
    expect(await exists(s.other.id)).toBe(true);
    expect((await restore(s.open.id, s.parent.id)).status).toBe(404);
    // Un issue vivo no se borra del todo por acá.
    expect((await purge(s.open.id, s.other.id)).status).toBe(404);
    expect(await exists(s.other.id)).toBe(true);
  });
});

describe('Track: quién ve la papelera', () => {
  it('sin sesión 401; otro workspace 404 y no puede restaurar ni borrar', async () => {
    const s = await setup();
    await deleteIssueTree(s.parent.id);
    session.user = null;
    expect((await list(s.open.id)).status).toBe(401);
    expect((await restore(s.open.id, s.parent.id)).status).toBe(401);
    expect((await purge(s.open.id, s.parent.id)).status).toBe(401);
    s.as(s.outsider, 'owner', s.otherTeam);
    const denied = await list(s.open.id);
    expect(denied.status).toBe(404);
    expect(JSON.stringify(await denied.json())).not.toContain(s.parent.title);
    expect((await restore(s.open.id, s.parent.id)).status).toBe(404);
    expect((await purge(s.open.id, s.parent.id)).status).toBe(404);
    expect(await deletedAt(s.parent.id)).toBeTruthy();
  });

  it('team privado: un admin que no es miembro no ve su papelera, no restaura ni borra del todo; quien entra, sí', async () => {
    const s = await setup();
    await deleteIssueTree(s.hidden.id);
    for (const [who, role] of [[s.admin, 'admin'], [s.member, 'member']] as const) {
      s.as(who, role);
      const denied = await list(s.secret.id);
      expect(denied.status).toBe(404);
      expect(JSON.stringify(await denied.json())).not.toContain(s.hidden.title);
      expect((await restore(s.secret.id, s.hidden.id)).status).toBe(404);
      expect((await purge(s.secret.id, s.hidden.id)).status).toBe(404);
      // Tampoco pidiéndolo por un team que sí ve.
      expect((await restore(s.open.id, s.hidden.id)).status).toBe(404);
      expect((await purge(s.open.id, s.hidden.id)).status).toBe(role === 'admin' ? 404 : 403);
      expect(JSON.stringify(await (await list(s.open.id)).json())).not.toContain(s.hidden.title);
    }
    expect(await deletedAt(s.hidden.id)).toBeTruthy();
    s.as(s.owner, 'owner');
    const mine = (await (await list(s.secret.id)).json()) as { rows: Array<{ id: string }> };
    expect(mine.rows.map((r) => r.id)).toEqual([s.hidden.id]);
    expect((await restore(s.secret.id, s.hidden.id)).status).toBe(200);
    expect((await getIssue(s.hidden.id))?.title).toBe(s.hidden.title);
  });
});

describe('Track: la página de un issue borrado', () => {
  it('quien ve el team lo encuentra por id o por identificador; un issue vivo, otro workspace o quien no entra al team privado, no', async () => {
    const s = await setup();
    await deleteIssueTree(s.parent.id);
    await deleteIssueTree(s.hidden.id);
    const lookup = (ref: string, u: { id: string }, teamId: string) => findDeletedIssue(ref, teamId, u.id);
    s.as(s.member, 'member');
    expect((await lookup(s.parent.id, s.owner, s.team.id))?.identifier).toBe(s.parent.identifier);
    expect((await lookup(s.parent.identifier.toLowerCase(), s.owner, s.team.id))?.id).toBe(s.parent.id);
    // El sub-issue que se fue con él también tiene aviso.
    expect((await lookup(s.child.id, s.owner, s.team.id))?.project.id).toBe(s.open.id);
    expect(await lookup(s.other.id, s.owner, s.team.id)).toBeNull();
    expect(await lookup('', s.owner, s.team.id)).toBeNull();
    // Team privado: ni el miembro común ni el admin que no entra.
    expect(await lookup(s.hidden.id, s.owner, s.team.id)).toBeNull();
    expect(await lookup(s.hidden.identifier, s.owner, s.team.id)).toBeNull();
    s.as(s.admin, 'admin');
    expect(await lookup(s.hidden.id, s.owner, s.team.id)).toBeNull();
    s.as(s.owner, 'owner');
    expect((await lookup(s.hidden.id, s.owner, s.team.id))?.title).toBe(s.hidden.title);
    // Otro workspace.
    s.as(s.outsider, 'owner', s.otherTeam);
    expect(await lookup(s.parent.id, s.outsider, s.otherTeam.id)).toBeNull();
    expect(await lookup(s.parent.identifier, s.outsider, s.otherTeam.id)).toBeNull();
    // Restaurado ya no está borrado.
    s.as(s.owner, 'owner');
    expect(await restoreDeletedIssue(s.open.id, s.parent.id)).toBe(2);
    expect(await lookup(s.parent.id, s.owner, s.team.id)).toBeNull();
  });
});

describe('Track: la papelera se vacía a los 30 días', () => {
  it('se va lo que cumplió 30 días; lo más nuevo y lo vivo quedan', async () => {
    const s = await setup();
    await deleteIssueTree(s.parent.id);
    await deleteIssueTree(s.other.id);
    const db = getDb();
    const old = new Date(Date.now() - (TRASH_DAYS + 1) * DAY).toISOString();
    await db.prepare('UPDATE track_issues SET deleted_at = ? WHERE deleted_root_id = ?').run(old, s.parent.id);
    expect(await purgeExpiredIssues(new Date())).toBeGreaterThanOrEqual(2);
    expect(await exists(s.parent.id)).toBe(false);
    expect(await exists(s.child.id)).toBe(false);
    expect(await exists(s.other.id)).toBe(true);
    expect(await exists(s.hidden.id)).toBe(true);
    // Sin nada vencido no borra nada.
    expect(await purgeExpiredIssues(new Date())).toBe(0);
    // A los 29 días sigue; a los 30 y un rato, no.
    expect(await purgeExpiredIssues(new Date(Date.now() + (TRASH_DAYS - 1) * DAY))).toBe(0);
    expect(await exists(s.other.id)).toBe(true);
    expect(await purgeExpiredIssues(new Date(Date.now() + TRASH_DAYS * DAY + 60_000))).toBeGreaterThanOrEqual(1);
    expect(await exists(s.other.id)).toBe(false);
  });

  it('la purga deja una entrada por team en el audit log, con cuántos se fueron; sin nada vencido no escribe', async () => {
    const s = await setup();
    await deleteIssueTree(s.parent.id);
    await deleteIssueTree(s.hidden.id);
    await deleteIssueTree(s.other.id);
    const db = getDb();
    const old = new Date(Date.now() - (TRASH_DAYS + 1) * DAY).toISOString();
    await db.prepare('UPDATE track_issues SET deleted_at = ? WHERE deleted_root_id IN (?, ?)').run(old, s.parent.id, s.hidden.id);
    const entries = async () =>
      (await db
        .prepare(`SELECT actor_id, via, entity_type, entity_id, entity_label, project_id, data FROM track_audit_log WHERE workspace_id = ? AND action = 'issue.auto_purged' ORDER BY project_id`)
        .all(s.team.id)) as Array<{ actor_id: string | null; via: string; entity_type: string; entity_id: string | null; entity_label: string | null; project_id: string; data: string }>;
    expect(await entries()).toEqual([]);
    expect(await purgeExpiredIssues(new Date())).toBeGreaterThanOrEqual(3);
    const rows = await entries();
    // Una por team, no una por issue: el padre y su sub-issue cuentan 2 en la misma entrada.
    expect(rows.map((r) => [r.project_id, JSON.parse(r.data)]).sort()).toEqual(
      [
        [s.open.id, { count: 2 }],
        [s.secret.id, { count: 1 }],
      ].sort(),
    );
    for (const r of rows) {
      expect(r.actor_id).toBeNull();
      expect(r.via).toBe('system');
      expect(r.entity_type).toBe('issue');
      // Ni el título ni el identificador de lo que se fue.
      expect(r.entity_id).toBeNull();
      expect(r.entity_label).toBeNull();
    }
    expect(JSON.stringify(rows)).not.toContain(s.hidden.title);
    // Nada vencido: ni borra ni escribe. Lo borrado hace poco sigue sin entrada.
    expect(await purgeExpiredIssues(new Date())).toBe(0);
    expect(await entries()).toHaveLength(2);
    expect(await exists(s.other.id)).toBe(true);
  });

  it('la entrada de la purga de un team privado no la ve un admin que no entra; quien entra, sí', async () => {
    const s = await setup();
    await deleteIssueTree(s.parent.id);
    await deleteIssueTree(s.hidden.id);
    const db = getDb();
    const old = new Date(Date.now() - (TRASH_DAYS + 1) * DAY).toISOString();
    await db.prepare('UPDATE track_issues SET deleted_at = ? WHERE deleted_root_id IN (?, ?)').run(old, s.parent.id, s.hidden.id);
    await purgeExpiredIssues(new Date());
    const audit = await import('@/app/api/track/audit/route');
    const seen = async (qs: string) => {
      const r = await audit.GET(new NextRequest(`http://x/api/track/audit${qs}`) as never);
      expect(r.status).toBe(200);
      return r;
    };
    const teamsOf = async () =>
      ((await (await seen('?action=issue.auto_purged')).json()) as { rows: Array<{ projectId: string | null }> }).rows.map((r) => r.projectId).sort();
    s.as(s.admin, 'admin');
    expect(await teamsOf()).toEqual([s.open.id]);
    const csv = await (await seen('?action=issue.auto_purged&format=csv')).text();
    expect(csv).toContain('Open');
    expect(csv).not.toContain('Secret');
    s.as(s.owner, 'owner');
    expect(await teamsOf()).toEqual([s.open.id, s.secret.id].sort());
    // Un miembro común no lee el audit log.
    s.as(s.member, 'member');
    expect((await audit.GET(new NextRequest('http://x/api/track/audit') as never)).status).toBe(403);
  });

  it('la purga va con el housekeeping del día: la corrida que toma un team purga, las siguientes del día no', async () => {
    const s = await setup();
    await deleteIssueTree(s.parent.id);
    const db = getDb();
    await db.prepare('UPDATE track_issues SET deleted_at = ? WHERE deleted_root_id = ?').run(new Date(Date.now() - 40 * DAY).toISOString(), s.parent.id);
    await db.prepare('UPDATE track_projects SET housekeeping_day = NULL WHERE id = ?').run(s.open.id);
    const first = await runHousekeeping({ limit: 1000 });
    expect(first.purged).toBeGreaterThanOrEqual(2);
    expect(await exists(s.parent.id)).toBe(false);
    // Misma fecha, todos los teams ya tomados: no purga de nuevo.
    await deleteIssueTree(s.other.id);
    await db.prepare('UPDATE track_issues SET deleted_at = ? WHERE deleted_root_id = ?').run(new Date(Date.now() - 40 * DAY).toISOString(), s.other.id);
    const again = await runHousekeeping({ limit: 1000 });
    expect(again.projects).toBe(0);
    expect(again.purged).toBe(0);
    expect(await exists(s.other.id)).toBe(true);
  });
});
