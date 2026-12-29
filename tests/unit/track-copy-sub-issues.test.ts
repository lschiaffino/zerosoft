import { describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { getDb } from '@/lib/db';
import { addMember, createTeam } from '@/lib/teams';
import { createIssue, createProject } from '@/lib/track-data';
import { makeUser } from './helpers';

const session = vi.hoisted(() => ({ user: null as null | Record<string, unknown> }));
vi.mock('@/lib/session', () => ({
  getCurrentUser: async () => session.user,
  realUserId: (u: { id: string; actingUser?: { id: string } }) => u.actingUser?.id ?? u.id,
  isWorkspaceAdmin: (u: { role?: string }) => u.role === 'owner' || u.role === 'admin',
}));
vi.mock('next/server', async (orig) => ({
  ...(await orig<typeof import('next/server')>()),
  after: () => {},
}));
vi.mock('@/lib/events', () => ({ emitEvent: async () => {}, emitEventSoon: async () => {} }));

const issuesRoute = await import('@/lib/routes/track/projects/[id]/issues/route');
const params = (id: string) => ({ params: Promise.resolve({ id }) });
const post = (body: unknown) =>
  new NextRequest('http://x', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }) as never;
const uid = () => crypto.randomUUID().slice(0, 6);

interface ChildRow {
  title: string;
  priority: string;
  assignee_id: string | null;
  estimate: number | null;
  due_date: string | null;
  project_id: string;
}

async function children(parentId: string): Promise<ChildRow[]> {
  return (await getDb()
    .prepare('SELECT title, priority, assignee_id, estimate, due_date, project_id FROM track_issues WHERE parent_id = ? ORDER BY identifier')
    .all(parentId)) as ChildRow[];
}

async function setup() {
  const owner = await makeUser('tcs-own');
  const member = await makeUser('tcs-mem');
  const team = await createTeam(owner.id, 'Acme');
  await addMember(team.id, member.id);
  const project = await createProject(owner.id, team.id, { name: 'Web', slug: `tcs-${uid()}` });
  const parent = await createIssue(project.id, owner.id, { title: 'Checkout revamp' }, { source: 'app' });
  await createIssue(project.id, owner.id, { title: 'Card form', parentId: parent.id, priority: 'high', estimate: 3, assigneeId: member.id, dueDate: '2027-01-10' }, { source: 'app' });
  await createIssue(project.id, owner.id, { title: 'Receipt email', parentId: parent.id }, { source: 'app' });
  return { owner, member, team, project, parent, as: { ...owner, team, role: 'owner' } };
}

describe('Track: Make a copy con sub-issues', () => {
  it('copia los sub-issues directos debajo de la copia; el original queda igual', async () => {
    const s = await setup();
    session.user = s.as;
    const res = await issuesRoute.POST(post({ title: 'Checkout revamp (copy)', copySubIssuesOf: s.parent.id }), params(s.project.id));
    expect(res.status).toBe(201);
    const copy = (await res.json()) as { id: string; child_count: number };
    expect(copy.child_count).toBe(2);
    const kids = await children(copy.id);
    expect(kids.map((k) => k.title)).toEqual(['Card form', 'Receipt email']);
    expect(kids[0]).toMatchObject({ priority: 'high', estimate: 3, assignee_id: s.member.id, due_date: null, project_id: s.project.id });
    expect((await children(s.parent.id)).length).toBe(2);
  });

  it('copia también los sub-issues de los sub-issues, cada nivel debajo de su copia (como Linear)', async () => {
    const s = await setup();
    session.user = s.as;
    const [card] = (await getDb().prepare("SELECT id FROM track_issues WHERE parent_id = ? AND title = 'Card form'").all(s.parent.id)) as Array<{ id: string }>;
    const validation = await createIssue(s.project.id, s.owner.id, { title: 'Card validation', parentId: card.id }, { source: 'app' });
    await createIssue(s.project.id, s.owner.id, { title: 'Luhn check', parentId: validation.id }, { source: 'app' });
    const res = await issuesRoute.POST(post({ title: 'Checkout revamp (copy)', copySubIssuesOf: s.parent.id }), params(s.project.id));
    expect(res.status).toBe(201);
    const copy = (await res.json()) as { id: string };
    const kids = (await getDb().prepare('SELECT id, title FROM track_issues WHERE parent_id = ? ORDER BY identifier').all(copy.id)) as Array<{ id: string; title: string }>;
    expect(kids.map((k) => k.title)).toEqual(['Card form', 'Receipt email']);
    const grand = (await getDb().prepare('SELECT id, title FROM track_issues WHERE parent_id = ?').all(kids[0].id)) as Array<{ id: string; title: string }>;
    expect(grand.map((g) => g.title)).toEqual(['Card validation']);
    expect(grand[0].id).not.toBe(validation.id);
    expect((await children(grand[0].id)).map((g) => g.title)).toEqual(['Luhn check']);
    // El original no se toca.
    expect((await children(validation.id)).map((g) => g.title)).toEqual(['Luhn check']);
  });

  it('el tope de 50 cuenta todos los niveles', async () => {
    const s = await setup();
    session.user = s.as;
    const [card] = (await getDb().prepare("SELECT id FROM track_issues WHERE parent_id = ? AND title = 'Card form'").all(s.parent.id)) as Array<{ id: string }>;
    for (let i = 0; i < 55; i++) await createIssue(s.project.id, s.owner.id, { title: `Step ${i}`, parentId: card.id }, { source: 'app' });
    const res = await issuesRoute.POST(post({ title: 'Big copy', copySubIssuesOf: s.parent.id }), params(s.project.id));
    const copy = (await res.json()) as { id: string };
    const total = (await getDb()
      .prepare(
        `WITH RECURSIVE d(id) AS (SELECT id FROM track_issues WHERE parent_id = ? UNION ALL SELECT i.id FROM track_issues i JOIN d ON i.parent_id = d.id) SELECT COUNT(*) AS c FROM d`,
      )
      .get(copy.id)) as { c: number };
    expect(total.c).toBe(50);
    // Los de arriba van primero: los dos directos están.
    expect((await children(copy.id)).map((k) => k.title)).toEqual(['Card form', 'Receipt email']);
  });

  it('sin pedirlo no copia nada', async () => {
    const s = await setup();
    session.user = s.as;
    const res = await issuesRoute.POST(post({ title: 'Solo' }), params(s.project.id));
    const copy = (await res.json()) as { id: string };
    expect(await children(copy.id)).toEqual([]);
  });

  it('otro workspace no puede copiar sub-issues de un issue que no ve, ni se crea el issue', async () => {
    const s = await setup();
    const stranger = await makeUser('tcs-str');
    const theirs = await createTeam(stranger.id, 'Otra');
    const theirProject = await createProject(stranger.id, theirs.id, { name: 'Theirs', slug: `tcx-${uid()}` });
    session.user = { ...stranger, team: theirs, role: 'owner' };
    const before = ((await getDb().prepare('SELECT COUNT(*) AS c FROM track_issues WHERE project_id = ?').get(theirProject.id)) as { c: number }).c;
    const res = await issuesRoute.POST(post({ title: 'Robo', copySubIssuesOf: s.parent.id }), params(theirProject.id));
    expect(res.status).toBe(400);
    const after = ((await getDb().prepare('SELECT COUNT(*) AS c FROM track_issues WHERE project_id = ?').get(theirProject.id)) as { c: number }).c;
    expect(after).toBe(before);
    // Un id que no existe, igual.
    expect((await issuesRoute.POST(post({ title: 'Nada', copySubIssuesOf: 'no-existe' }), params(theirProject.id))).status).toBe(400);
  });
});
