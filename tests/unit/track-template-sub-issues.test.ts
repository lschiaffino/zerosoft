import { describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { getDb } from '@/lib/db';
import { addMember, createTeam, removeMember } from '@/lib/teams';
import { createProject, listStatuses } from '@/lib/track-data';
import { createTemplate, getTemplate } from '@/lib/track-templates';
import { formFieldsSchema } from '@/lib/track-forms';
import { parseTemplateSubIssues, subIssuePayloads, subIssuesJson } from '@/lib/track-template-sub-issues';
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
const templatesRoute = await import('@/lib/routes/track/projects/[id]/templates/route');
const templateRoute = await import('@/lib/routes/track/templates/[id]/route');
const params = (id: string) => ({ params: Promise.resolve({ id }) });
const req = (method: string, body: unknown) =>
  new NextRequest('http://x', { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }) as never;
const uid = () => crypto.randomUUID().slice(0, 6);

interface ChildRow {
  title: string;
  priority: string;
  assignee_id: string | null;
  estimate: number | null;
  parent_id: string;
  cycle_id: string | null;
  triage: number;
}

async function children(parentId: string): Promise<ChildRow[]> {
  return (await getDb()
    .prepare('SELECT title, priority, assignee_id, estimate, parent_id, cycle_id, triage FROM track_issues WHERE parent_id = ? ORDER BY identifier')
    .all(parentId)) as ChildRow[];
}

async function setup() {
  const owner = await makeUser('tsi-own');
  const member = await makeUser('tsi-mem');
  const stranger = await makeUser('tsi-str');
  const team = await createTeam(owner.id, 'Acme');
  await addMember(team.id, member.id);
  const project = await createProject(owner.id, team.id, { name: 'Web', slug: `tsi-${uid()}` });
  const other = await createProject(owner.id, team.id, { name: 'Ops', slug: `tso-${uid()}` });
  const as = { owner: { ...owner, team, role: 'owner' } };
  return { owner, member, stranger, team, project, other, as };
}

describe('Track: sub-issues en plantillas de issue', () => {
  it('lee la columna JSON sin romperse con datos viejos o inválidos', () => {
    expect(parseTemplateSubIssues(undefined)).toEqual([]);
    expect(parseTemplateSubIssues('not json')).toEqual([]);
    expect(parseTemplateSubIssues('{"a":1}')).toEqual([]);
    expect(parseTemplateSubIssues(JSON.stringify([{ title: 'Ok' }, { title: '' }, { nope: 1 }]))).toEqual([{ title: 'Ok' }]);
    const json = subIssuesJson([{ title: '  Tests  ', description: ' ', priority: 'none', assigneeId: null, estimate: 2 }]);
    expect(JSON.parse(json)).toEqual([{ title: 'Tests', estimate: 2 }]);
  });

  it('cada sub-issue hereda project, cycle y milestones del padre', () => {
    const payloads = subIssuePayloads(
      { sub_issues: JSON.stringify([{ title: 'Design', priority: 'high', description: 'Mockups' }]) },
      { id: 'p1', plan_id: 'plan', cycle_id: 'cyc', milestone_id: 'ms', plan_milestone_id: 'pms' },
    );
    expect(payloads).toEqual([
      {
        title: 'Design',
        description: [{ type: 'text', text: 'Mockups' }],
        priority: 'high',
        assigneeId: null,
        estimate: null,
        parentId: 'p1',
        planId: 'plan',
        cycleId: 'cyc',
        milestoneId: 'ms',
        planMilestoneId: 'pms',
      },
    ]);
  });

  it('la plantilla guarda sus sub-issues y rechaza un asignado de afuera del team', async () => {
    const s = await setup();
    session.user = s.as.owner;
    const bad = await templatesRoute.POST(req('POST', { name: 'Bad', subIssues: [{ title: 'X', assigneeId: s.stranger.id }] }), params(s.project.id));
    expect(bad.status).toBe(400);
    const res = await templatesRoute.POST(
      req('POST', { name: 'Feature', subIssues: [{ title: 'Design', priority: 'high', assigneeId: s.member.id }, { title: 'Build', estimate: 3 }] }),
      params(s.project.id),
    );
    expect(res.status).toBe(201);
    const tpl = (await res.json()) as { id: string; sub_issues: string };
    expect(parseTemplateSubIssues(tpl.sub_issues).map((x) => x.title)).toEqual(['Design', 'Build']);

    const patched = await templateRoute.PATCH(req('PATCH', { subIssues: [{ title: 'Only one' }] }), params(tpl.id));
    expect(patched.status).toBe(200);
    expect(parseTemplateSubIssues((await getTemplate(tpl.id))!.sub_issues)).toEqual([{ title: 'Only one' }]);
    const badPatch = await templateRoute.PATCH(req('PATCH', { subIssues: [{ title: 'Y', assigneeId: s.stranger.id }] }), params(tpl.id));
    expect(badPatch.status).toBe(400);
    session.user = null;
  });

  it('crear un issue con la plantilla crea sus sub-issues debajo, en orden', async () => {
    const s = await setup();
    const tpl = await createTemplate(s.project, {
      name: 'Feature',
      subIssues: [
        { title: 'Design', priority: 'high', assigneeId: s.member.id },
        { title: 'Build', estimate: 3 },
      ],
    });
    session.user = s.as.owner;
    const res = await issuesRoute.POST(req('POST', { title: 'Checkout v2', templateId: tpl.id }), params(s.project.id));
    expect(res.status).toBe(201);
    const parent = (await res.json()) as { id: string };
    const subs = await children(parent.id);
    expect(subs.map((c) => [c.title, c.priority, c.assignee_id, c.estimate])).toEqual([
      ['Design', 'high', s.member.id, null],
      ['Build', 'none', null, 3],
    ]);
    expect(subs.every((c) => c.triage === 0)).toBe(true);

    // Sin plantilla: ningún sub-issue.
    const plain = (await (await issuesRoute.POST(req('POST', { title: 'Plain' }), params(s.project.id))).json()) as { id: string };
    expect(await children(plain.id)).toEqual([]);
    session.user = null;
  });

  it('un asignado que ya no puede ser asignado queda sin asignar en vez de perder el sub-issue', async () => {
    const s = await setup();
    const tpl = await createTemplate(s.project, { name: 'Stale', subIssues: [{ title: 'Review', assigneeId: s.member.id }] });
    await removeMember(s.team.id, s.member.id);
    session.user = s.as.owner;
    const parent = (await (await issuesRoute.POST(req('POST', { title: 'Release', templateId: tpl.id }), params(s.project.id))).json()) as { id: string };
    expect((await children(parent.id)).map((c) => [c.title, c.assignee_id])).toEqual([['Review', null]]);
    session.user = null;
  });

  it('cada sub-issue puede empezar en un estado del team (como en Linear); sin estado, el de entrada', async () => {
    const s = await setup();
    const statuses = await listStatuses(s.project.id);
    const started = statuses.find((x) => x.category === 'in_progress')!;
    const foreign = (await listStatuses(s.other.id)).find((x) => x.category === 'in_progress')!;
    expect(JSON.parse(subIssuesJson([{ title: 'A', statusId: started.id }, { title: 'B', statusId: null }]))).toEqual([{ title: 'A', statusId: started.id }, { title: 'B' }]);
    expect(subIssuePayloads({ sub_issues: JSON.stringify([{ title: 'A', statusId: started.id }]) }, { id: 'p', plan_id: null, cycle_id: null, milestone_id: null })[0].statusId).toBe(started.id);

    session.user = s.as.owner;
    // Un estado de otro team no se guarda, ni al crear ni al editar.
    const bad = await templatesRoute.POST(req('POST', { name: 'Bad', subIssues: [{ title: 'X', statusId: foreign.id }] }), params(s.project.id));
    expect(bad.status).toBe(400);
    const res = await templatesRoute.POST(req('POST', { name: 'Flow', subIssues: [{ title: 'Spike', statusId: started.id }, { title: 'Ship' }] }), params(s.project.id));
    expect(res.status).toBe(201);
    const tpl = (await res.json()) as { id: string };
    expect((await templateRoute.PATCH(req('PATCH', { subIssues: [{ title: 'Y', statusId: foreign.id }] }), params(tpl.id))).status).toBe(400);

    const parent = (await (await issuesRoute.POST(req('POST', { title: 'Checkout', templateId: tpl.id }), params(s.project.id))).json()) as { id: string; status_id: string };
    const rows = (await getDb().prepare('SELECT title, status_id FROM track_issues WHERE parent_id = ? ORDER BY identifier').all(parent.id)) as Array<{ title: string; status_id: string }>;
    expect(rows).toEqual([
      { title: 'Spike', status_id: started.id },
      { title: 'Ship', status_id: parent.status_id },
    ]);

    // Si el estado se borra después, el sub-issue igual se crea, con el de entrada.
    await getDb().prepare('DELETE FROM track_statuses WHERE id = ?').run(started.id);
    const again = (await (await issuesRoute.POST(req('POST', { title: 'Again', templateId: tpl.id }), params(s.project.id))).json()) as { id: string; status_id: string };
    const kids = (await getDb().prepare('SELECT status_id FROM track_issues WHERE parent_id = ?').all(again.id)) as Array<{ status_id: string }>;
    expect(kids).toHaveLength(2);
    expect(kids.every((k) => k.status_id === again.status_id)).toBe(true);
    session.user = null;
  });

  it('rechaza una plantilla de otro team o un formulario', async () => {
    const s = await setup();
    const foreign = await createTemplate(s.other, { name: 'Ops', subIssues: [{ title: 'Page' }] });
    const form = await createTemplate(s.project, {
      name: 'Form',
      fields: formFieldsSchema.parse([{ id: 'a', label: 'A', type: 'text' }]),
    });
    session.user = s.as.owner;
    expect((await issuesRoute.POST(req('POST', { title: 'X', templateId: foreign.id }), params(s.project.id))).status).toBe(400);
    expect((await issuesRoute.POST(req('POST', { title: 'X', templateId: form.id }), params(s.project.id))).status).toBe(400);
    expect((await issuesRoute.POST(req('POST', { title: 'X', templateId: 'missing' }), params(s.project.id))).status).toBe(400);
    session.user = null;
  });
});
