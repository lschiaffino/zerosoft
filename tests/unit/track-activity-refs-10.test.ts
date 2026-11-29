/**
 * Track: la actividad de un issue nombra otros issues (una relación, un
 * sub-issue, el padre). Si ese otro issue es de un team privado que quien mira
 * no ve, la actividad sale sin su identificador, título ni link, como las
 * relaciones y los sub-issues de la ficha. Miradas: anónimo, miembro sin el
 * team privado, miembro con acceso. Datos inventados.
 */
import { describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import type { SessionUser } from '@/lib/session';
import { createIssue, createIssueRelation, createProject, listIssueActivities, updateIssue } from '@/lib/track-data';
import { addProjectAccess, runAsTrackViewer, setProjectVisibility } from '@/lib/track-access';
import { asMember, workspaceWithMember } from './access-helpers';

const session = vi.hoisted(() => ({ user: null as SessionUser | null }));
vi.mock('@/lib/session', async (orig) => ({ ...((await orig()) as object), getCurrentUser: async () => session.user }));

const SECRET_TITLE = 'zz-private-issue-title';

async function setup(label: string) {
  const w = await workspaceWithMember(label);
  const open = await createProject(w.owner.id, w.team.id, { name: 'Open' });
  const secret = await createProject(w.owner.id, w.team.id, { name: 'Private' });
  const issue = await createIssue(open.id, w.owner.id, { title: 'Visible', priority: 'low', description: [] });
  const sibling = await createIssue(open.id, w.owner.id, { title: 'Visible child', priority: 'low', description: [] });
  const hidden = await createIssue(secret.id, w.owner.id, { title: SECRET_TITLE, priority: 'low', description: [] });
  await setProjectVisibility(secret.id, 'private', w.owner.id);
  await addProjectAccess(secret.id, w.friend.id, w.owner.id);
  // Quien ve los dos teams relaciona el privado con el visible y lo cuelga como sub-issue (y otro visible también).
  await runAsTrackViewer(w.friend.id, async () => {
    await createIssueRelation(issue.id, w.friend.id, hidden.id);
    await updateIssue(hidden.id, { parentId: issue.id } as never, w.friend.id);
    await updateIssue(sibling.id, { parentId: issue.id } as never, w.friend.id);
  });
  return { w, issue, sibling, hidden };
}

const metaOf = (rows: Array<{ type: string; meta: string }>) => rows.map((r) => ({ type: r.type, meta: JSON.parse(r.meta) as Record<string, unknown> }));

describe('actividad de un issue: lo de teams que no se ven sale sin nombre', () => {
  it('miembro sin el team privado: ni el identificador ni el título del issue privado', async () => {
    const s = await setup('tar-member');
    const rows = await runAsTrackViewer(s.w.member.id, () => listIssueActivities(s.issue.id));
    const text = JSON.stringify(rows);
    expect(text).not.toContain(SECRET_TITLE);
    expect(text).not.toContain(s.hidden.identifier);
    expect(text).not.toContain(s.hidden.id);
    const meta = metaOf(rows);
    // La relación y el sub-issue siguen en la actividad, sin a qué issue apuntan.
    expect(meta.some((m) => m.type === 'relation_added' && m.meta.relatedIssueId === '')).toBe(true);
    // El sub-issue visible se sigue nombrando.
    expect(meta.some((m) => m.meta.field === 'subissue' && m.meta.childId === s.sibling.id)).toBe(true);
    expect(meta.some((m) => m.meta.field === 'subissue' && m.meta.childId === '')).toBe(true);
  });

  it('el padre de un team que no ve sale como "—"; un issue borrado queda como se guardó', async () => {
    const s = await setup('tar-parent');
    const { getDb } = await import('@/lib/db');
    const orphan = await createIssue(s.issue.project_id, s.w.owner.id, { title: 'Child of private', priority: 'low', description: [] });
    await runAsTrackViewer(s.w.friend.id, () => updateIssue(orphan.id, { parentId: s.hidden.id } as never, s.w.friend.id));
    const rows = metaOf(await runAsTrackViewer(s.w.member.id, () => listIssueActivities(orphan.id)));
    const parent = rows.find((m) => m.meta.field === 'parent');
    expect(parent?.meta).toMatchObject({ to: '—', toId: '' });
    expect(JSON.stringify(rows)).not.toContain(s.hidden.identifier);
    // Un sub-issue visible que después se borra: la actividad del padre conserva su identificador.
    await getDb().prepare('DELETE FROM track_issues WHERE id = ?').run(s.sibling.id);
    const after = metaOf(await runAsTrackViewer(s.w.member.id, () => listIssueActivities(s.issue.id)));
    expect(after.some((m) => m.meta.field === 'subissue' && m.meta.childId === s.sibling.id && m.meta.child === s.sibling.identifier)).toBe(true);
  });

  it('con acceso al team privado se ve todo; también por la ruta de la API', async () => {
    const s = await setup('tar-friend');
    const rows = await runAsTrackViewer(s.w.friend.id, () => listIssueActivities(s.issue.id));
    expect(JSON.stringify(rows)).toContain(s.hidden.identifier);
    const route = await import('@/lib/routes/track/issues/[id]/activities/route');
    // La ruta mira con la sesión; Track lee a la persona de la sesión del pedido (acá, la misma persona con runAsTrackViewer).
    const call = async (user: SessionUser | null) => {
      session.user = user;
      const run = async () => {
        const res = await route.GET(new NextRequest(`http://localhost/api/track/issues/${s.issue.id}/activities`), { params: Promise.resolve({ id: s.issue.id }) });
        return { status: res.status, text: await res.text() };
      };
      const me = user ? (user.actingUser?.id ?? user.id) : null;
      return me ? runAsTrackViewer(me, run, 'app') : run();
    };
    expect((await call(null)).status).toBe(401);
    const inTeam = (u: SessionUser) => ({ ...u, team: { id: s.w.team.id } }) as unknown as SessionUser;
    const member = await call(inTeam(asMember(s.w.owner, s.w.member)));
    expect(member.status).toBe(200);
    expect(member.text).not.toContain(SECRET_TITLE);
    expect(member.text).not.toContain(s.hidden.identifier);
    const friend = await call(inTeam(asMember(s.w.owner, s.w.friend)));
    expect(friend.text).toContain(s.hidden.identifier);
  });
});
