import { describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { getDb } from '@/lib/db';
import { createIssue, createProject, getIssue, updateIssue } from '@/lib/track-data';
import { createLabel, getLabel, parseIssueLabels } from '@/lib/track-labels';
import { addLabelInGroup, applicableLabels, applyLabelGroups, labelGroupIds, labelPath, type GroupableLabel } from '@/lib/track-label-groups';
import { hasExactOption } from '@/lib/cmdk-context';
import { makeUser } from './helpers';

const session = vi.hoisted(() => ({ user: null as null | Record<string, unknown> }));
vi.mock('@/lib/session', () => ({
  getCurrentUser: async () => session.user,
  realUserId: (u: { id: string; actingUser?: { id: string } }) => u.actingUser?.id ?? u.id,
  isWorkspaceAdmin: (u: { role?: string }) => u.role === 'owner' || u.role === 'admin',
}));

const labelRoute = await import('@/lib/routes/track/labels/[id]/route');
const bulkRoute = await import('@/app/api/track/issues/bulk/route');

const json = (url: string, method: string, body?: unknown) =>
  new NextRequest(`http://x${url}`, {
    method,
    headers: { 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  }) as never;
const params = (id: string) => ({ params: Promise.resolve({ id }) });
const app = { source: 'app' as const };

const ALL: GroupableLabel[] = [
  { id: 'type', name: 'Type' },
  { id: 'bug', name: 'Bug', parent_id: 'type' },
  { id: 'feature', name: 'Feature', parent_id: 'type' },
  { id: 'area', name: 'Area', multi_select: 1 },
  { id: 'web', name: 'Web', parent_id: 'area' },
  { id: 'api', name: 'API', parent_id: 'area' },
  { id: 'urgent', name: 'Customer' },
];
const ids = (xs: Array<{ id: string }>) => xs.map((x) => x.id);

describe('Track: grupos de labels (lógica)', () => {
  it('un grupo de una opción deja el último label; uno de varias los deja todos', () => {
    expect(ids(applyLabelGroups([{ id: 'bug' }, { id: 'feature' }], ALL))).toEqual(['feature']);
    expect(ids(applyLabelGroups([{ id: 'web' }, { id: 'api' }, { id: 'urgent' }], ALL))).toEqual(['web', 'api', 'urgent']);
    expect(ids(applyLabelGroups([{ id: 'bug' }, { id: 'web' }, { id: 'urgent' }], ALL))).toEqual(['bug', 'web', 'urgent']);
  });

  it('con los labels de antes solo ordena los grupos a los que se sumó uno', () => {
    // Datos viejos con dos del mismo grupo: cambiar otro label no los toca.
    expect(ids(applyLabelGroups([{ id: 'bug' }, { id: 'feature' }, { id: 'urgent' }], ALL, ['bug', 'feature']))).toEqual(['bug', 'feature', 'urgent']);
    // Sumar uno al grupo sí: queda el nuevo.
    expect(ids(applyLabelGroups([{ id: 'bug' }, { id: 'feature' }], ALL, ['bug']))).toEqual(['feature']);
  });

  it('elegir en un selector reemplaza al hermano y no duplica', () => {
    expect(ids(addLabelInGroup([{ id: 'bug' }, { id: 'urgent' }], { id: 'feature' }, ALL))).toEqual(['urgent', 'feature']);
    expect(ids(addLabelInGroup([{ id: 'web' }], { id: 'api' }, ALL))).toEqual(['web', 'api']);
    expect(ids(addLabelInGroup([{ id: 'bug' }], { id: 'bug' }, ALL))).toEqual(['bug']);
  });

  it('los grupos no se aplican y los labels muestran su grupo', () => {
    expect([...labelGroupIds(ALL)].sort()).toEqual(['area', 'type']);
    expect(applicableLabels(ALL).map((l) => labelPath(l, ALL))).toEqual(['Area › API', 'Area › Web', 'Customer', 'Type › Bug', 'Type › Feature']);
  });

  it('tipear el nombre de un label con grupo no ofrece crearlo de nuevo', () => {
    const opt = { id: 'label:bug', label: 'Type › Bug', name: 'Bug' };
    expect(hasExactOption([opt], 'bug')).toBe(true);
    expect(hasExactOption([opt], 'type › bug')).toBe(true);
    expect(hasExactOption([opt], 'bu')).toBe(false);
  });
});

describe('Track: grupos de labels (API)', () => {
  it('guardar un issue deja un label por grupo; el grupo de varias opciones se elige en ajustes', async () => {
    const a = await makeUser('lg');
    const p = await createProject(a.id, null, { name: 'Groups' });
    const type = await createLabel(a.id, { name: 'Type' });
    if (!type.ok) throw new Error('setup');
    const bug = await createLabel(a.id, { name: 'Bug', parentId: type.label.id });
    const feature = await createLabel(a.id, { name: 'Feature', parentId: type.label.id });
    const other = await createLabel(a.id, { name: 'Docs' });
    if (!bug.ok || !feature.ok || !other.ok) throw new Error('setup');

    // Alta con dos del mismo grupo: queda el último.
    const issue = await createIssue(p.id, a.id, { title: 'uno', description: [], labels: [{ id: bug.label.id }, { id: feature.label.id }] }, app);
    expect(ids(parseIssueLabels((await getIssue(issue.id))!.labels))).toEqual([feature.label.id]);

    // Sumar Bug reemplaza a Feature.
    await updateIssue(issue.id, { labels: [{ id: feature.label.id }, { id: bug.label.id }, { id: other.label.id }] }, a.id);
    expect(ids(parseIssueLabels((await getIssue(issue.id))!.labels))).toEqual([bug.label.id, other.label.id]);

    // Un issue viejo con los dos no pierde ninguno al cambiar otro label.
    await getDb().prepare('UPDATE track_issues SET labels = ? WHERE id = ?').run(
      JSON.stringify([bug.label, feature.label].map((l) => ({ id: l.id, name: l.name, color: l.color }))),
      issue.id,
    );
    await updateIssue(issue.id, { labels: [{ id: bug.label.id }, { id: feature.label.id }, { id: other.label.id }] }, a.id);
    expect(ids(parseIssueLabels((await getIssue(issue.id))!.labels))).toEqual([bug.label.id, feature.label.id, other.label.id]);

    // Ajustes: solo un admin cambia el grupo a varias opciones.
    session.user = { ...a, team: null, role: 'member' };
    expect((await labelRoute.PATCH(json('/l', 'PATCH', { multiSelect: true }), params(type.label.id))).status).toBe(403);
    session.user = { ...a, team: null, role: 'owner' };
    expect((await labelRoute.PATCH(json('/l', 'PATCH', { multiSelect: 'yes' }), params(type.label.id))).status).toBe(400);
    const res = await labelRoute.PATCH(json('/l', 'PATCH', { multiSelect: true }), params(type.label.id));
    expect(res.status).toBe(200);
    expect(((await res.json()) as { multi_select: number }).multi_select).toBe(1);
    expect((await getLabel(a.id, type.label.id))?.multi_select).toBe(1);

    // Con varias opciones se pueden tener los dos.
    await updateIssue(issue.id, { labels: [{ id: bug.label.id }] }, a.id);
    await updateIssue(issue.id, { labels: [{ id: bug.label.id }, { id: feature.label.id }] }, a.id);
    expect(ids(parseIssueLabels((await getIssue(issue.id))!.labels))).toEqual([bug.label.id, feature.label.id]);
    session.user = null;
  });

  it('edición masiva: el label nuevo reemplaza al de su grupo aunque el issue esté en el tope', async () => {
    const a = await makeUser('lgb');
    const p = await createProject(a.id, null, { name: 'Bulk groups' });
    const type = await createLabel(a.id, { name: 'Kind' });
    if (!type.ok) throw new Error('setup');
    const bug = await createLabel(a.id, { name: 'Defect', parentId: type.label.id });
    const feature = await createLabel(a.id, { name: 'Request', parentId: type.label.id });
    if (!bug.ok || !feature.ok) throw new Error('setup');
    const fillers = [];
    for (let i = 0; i < 9; i += 1) {
      const f = await createLabel(a.id, { name: `F${i}` });
      if (!f.ok) throw new Error('setup');
      fillers.push({ id: f.label.id });
    }
    const issue = await createIssue(p.id, a.id, { title: 'lleno', description: [], labels: [{ id: bug.label.id }, ...fillers] }, app);
    expect(parseIssueLabels((await getIssue(issue.id))!.labels)).toHaveLength(10);

    session.user = { ...a, team: null, role: 'member' };
    const body = (await (
      await bulkRoute.POST(json('/b', 'POST', { action: 'update', issueIds: [issue.id], patch: { addLabelIds: [feature.label.id] } }))
    ).json()) as { updated: string[]; skipped: unknown[] };
    session.user = null;
    expect(body.updated).toEqual([issue.id]);
    const after = ids(parseIssueLabels((await getIssue(issue.id))!.labels));
    expect(after).toHaveLength(10);
    expect(after).toContain(feature.label.id);
    expect(after).not.toContain(bug.label.id);
  });
});
