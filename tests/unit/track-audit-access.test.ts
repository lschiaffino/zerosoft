import { describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { getDb } from '@/lib/db';
import { addMember, createTeam } from '@/lib/teams';
import { createIssue, createProject, updateIssue } from '@/lib/track-data';
import { listAudit } from '@/lib/track-audit';
import { makeUser } from './helpers';

/**
 * Audit log de Track: quién lo puede leer. Solo los admins del workspace; un miembro común recibe 403, otro
 * workspace no ve nada de este, y a un admin no se le muestran los issues de un team privado al que no entra.
 * Registrar un cambio es una sola fila por evento.
 */

const session = vi.hoisted(() => ({ user: null as null | Record<string, unknown> }));
vi.mock('@/lib/session', () => ({
  getCurrentUser: async () => session.user,
  realUserId: (u: { id: string; actingUser?: { id: string } }) => u.actingUser?.id ?? u.id,
  isWorkspaceAdmin: (u: { role?: string }) => u.role === 'owner' || u.role === 'admin',
}));

const route = await import('@/app/api/track/audit/route');
const get = (qs = '') => route.GET(new NextRequest(`http://x/api/track/audit${qs}`) as never);
const uid = () => crypto.randomUUID().slice(0, 6);

type Row = { action: string; entityLabel: string | null; entityId: string | null };

/** Los eventos se escriben después de la operación: se espera la fila. */
async function waitForRow(ws: string, pred: (r: Row) => boolean): Promise<Row | undefined> {
  for (let i = 0; i < 80; i++) {
    const row = (await listAudit(ws, {})).rows.find(pred);
    if (row) return row;
    await new Promise((r) => setTimeout(r, 25));
  }
  return undefined;
}

async function setup() {
  const owner = await makeUser('aua-own');
  const admin = await makeUser('aua-adm');
  const member = await makeUser('aua-mem');
  const team = await createTeam(owner.id, 'Audit Access');
  await addMember(team.id, admin.id);
  await addMember(team.id, member.id);
  const open = await createProject(owner.id, team.id, { name: 'Open', slug: `auo-${uid()}` });
  const secret = await createProject(owner.id, team.id, { name: 'Secret', slug: `aus-${uid()}` });
  const db = getDb();
  await db.prepare("UPDATE track_projects SET visibility = 'private' WHERE id = ?").run(secret.id);
  await db.prepare('INSERT OR IGNORE INTO track_project_access (project_id, user_id) VALUES (?, ?)').run(secret.id, owner.id);
  const openIssue = await createIssue(open.id, owner.id, { title: `Visible ${uid()}` }, { source: 'app' });
  const secretIssue = await createIssue(secret.id, owner.id, { title: `Hidden ${uid()}` }, { source: 'app' });
  await waitForRow(team.id, (r) => r.action === 'issue.created' && r.entityId === secretIssue.id);
  await waitForRow(team.id, (r) => r.action === 'issue.created' && r.entityId === openIssue.id);
  return { owner, admin, member, team, open, secret, openIssue, secretIssue };
}

describe('Track audit log: quién lo lee', () => {
  it('sin sesión 401, un miembro común 403, un admin 200', async () => {
    const s = await setup();
    session.user = null;
    expect((await get()).status).toBe(401);
    session.user = { ...s.member, team: s.team, role: 'member' };
    const denied = await get();
    expect(denied.status).toBe(403);
    expect(JSON.stringify(await denied.json())).not.toContain('Visible');
    // El CSV tampoco.
    expect((await get('?format=csv')).status).toBe(403);
    session.user = { ...s.owner, team: s.team, role: 'owner' };
    const ok = await get();
    expect(ok.status).toBe(200);
    const body = (await ok.json()) as { rows: Row[] };
    expect(body.rows.some((r) => r.entityId === s.openIssue.id)).toBe(true);
  });

  it('un admin que no entra a un team privado no ve sus issues, ni en la lista ni en el CSV; quien entra, sí', async () => {
    const s = await setup();
    session.user = { ...s.admin, team: s.team, role: 'admin' };
    const body = (await (await get()).json()) as { rows: Row[] };
    expect(body.rows.some((r) => r.entityId === s.openIssue.id)).toBe(true);
    expect(body.rows.some((r) => r.entityId === s.secretIssue.id)).toBe(false);
    expect(JSON.stringify(body.rows)).not.toContain(s.secretIssue.title);
    const csv = await (await get('?format=csv')).text();
    expect(csv).toContain(s.openIssue.title);
    expect(csv).not.toContain(s.secretIssue.title);
    // Buscar por el título tampoco lo trae.
    const found = (await (await get(`?q=${encodeURIComponent(s.secretIssue.title)}`)).json()) as { rows: Row[]; total: number };
    expect(found.total).toBe(0);
    session.user = { ...s.owner, team: s.team, role: 'owner' };
    const mine = (await (await get()).json()) as { rows: Row[] };
    expect(mine.rows.some((r) => r.entityId === s.secretIssue.id)).toBe(true);
  });

  it('el admin de otro workspace no ve nada de este', async () => {
    const s = await setup();
    const stranger = await makeUser('aua-str');
    const theirs = await createTeam(stranger.id, 'Otra');
    session.user = { ...stranger, team: theirs, role: 'owner' };
    const body = (await (await get()).json()) as { rows: Row[]; total: number };
    expect(body.rows.some((r) => r.entityId === s.openIssue.id || r.entityId === s.secretIssue.id)).toBe(false);
    expect((await (await get(`?q=${encodeURIComponent(s.openIssue.title)}`)).json() as { total: number }).total).toBe(0);
  });

  it('un cambio en un issue deja una sola fila, con quién y qué', async () => {
    const s = await setup();
    const count = async () =>
      ((await getDb().prepare("SELECT COUNT(*) AS c FROM track_audit_log WHERE workspace_id = ? AND action = 'issue.updated' AND entity_id = ?").get(s.team.id, s.openIssue.id)) as { c: number }).c;
    expect(await count()).toBe(0);
    await updateIssue(s.openIssue.id, { priority: 'high' }, s.member.id);
    for (let i = 0; i < 80 && (await count()) === 0; i++) await new Promise((r) => setTimeout(r, 25));
    await new Promise((r) => setTimeout(r, 150));
    expect(await count()).toBe(1);
    const row = (await listAudit(s.team.id, { action: 'issue.updated' })).rows.find((r) => r.entityId === s.openIssue.id)!;
    expect(row.actorId).toBe(s.member.id);
    expect(JSON.stringify(row.data)).toContain('high');
  });
});
