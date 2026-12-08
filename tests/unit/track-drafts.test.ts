import { describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { createIssue, createProject } from '@/lib/track-data';
import { cleanDraftData, descriptionText, draftDataFromIssue, draftScope, listDrafts, MAX_DRAFTS, saveDraft } from '@/lib/track-drafts';
import { setProjectVisibility } from '@/lib/track-access';
import { addMember, createTeam } from '@/lib/teams';
import { makeUser } from './helpers';

const session = vi.hoisted(() => ({ user: null as null | Record<string, unknown> }));
vi.mock('@/lib/session', () => ({
  getCurrentUser: async () => session.user,
  realUserId: (u: { id: string; actingUser?: { id: string } }) => u.actingUser?.id ?? u.id,
  isWorkspaceAdmin: (u: { role?: string }) => u.role === 'owner' || u.role === 'admin',
}));
vi.mock('next/server', async (orig) => ({
  ...(await orig<typeof import('next/server')>()),
  after: (task: () => Promise<void>) => {
    void task().catch(() => {});
  },
}));
vi.mock('@/lib/events', () => ({ emitEvent: async () => {} }));

const route = await import('@/app/api/track/drafts/route');

const req = (method: string, body?: unknown, query = '') =>
  new NextRequest(`http://x/api/track/drafts${query}`, {
    method,
    headers: { 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  }) as never;

async function setup() {
  const owner = await makeUser('drown');
  const dev = await makeUser('drdev');
  const t = await createTeam(owner.id, 'Drafts team');
  await addMember(t.id, dev.id);
  const project = await createProject(owner.id, t.id, { name: `DR ${crypto.randomUUID().slice(0, 6)}` });
  const as = (u: { id: string; email: string }) => ({ ...u, team: { id: t.id }, workspace: { id: t.id }, role: 'member' });
  return { owner, dev, team: t, project, as };
}

describe('Track: datos de un borrador', () => {
  it('se queda con los campos conocidos y acota lo raro', () => {
    const d = cleanDraftData({ projectId: 'p', title: 'Hola', priority: 'nope', estimate: 'x', labels: [{ id: 'l1', name: 'Bug', color: '#f00' }, { nope: 1 }], hack: 1 });
    expect(d).toMatchObject({ projectId: 'p', title: 'Hola', priority: 'none', estimate: null, labels: [{ id: 'l1', name: 'Bug', color: '#f00' }] });
    expect('hack' in d).toBe(false);
  });

  it('los borradores son por workspace, también en los nuevos (sin equipo de antes de 128)', () => {
    expect(draftScope({ team: null, workspace: { id: 'ws_a' } })).toBe('ws_a');
    expect(draftScope({ team: null, workspace: { id: 'ws_b' } })).not.toBe(draftScope({ team: null, workspace: { id: 'ws_a' } }));
    expect(draftScope({ team: { id: 't1' }, workspace: { id: 't1' } })).toBe('t1');
  });

  it('la descripción de un issue (bloques) pasa a texto', () => {
    expect(descriptionText(JSON.stringify([{ type: 'text', text: 'uno' }, { type: 'text', text: 'dos' }]))).toBe('uno\n\ndos');
    expect(descriptionText('texto viejo')).toBe('texto viejo');
    expect(descriptionText('')).toBe('');
  });
});

describe('Track: borradores en el servidor', () => {
  it('guardar, actualizar el mismo, listar y borrar; cada uno ve solo los suyos', async () => {
    const s = await setup();
    session.user = s.as(s.dev);
    const created = await route.POST(req('POST', { data: { projectId: s.project.id, title: 'Idea', description: 'algo' } }));
    expect(created.status).toBe(201);
    const draft = (await created.json()) as { id: string; title: string };
    expect(draft.title).toBe('Idea');

    // Cerrar otra vez el composer con el mismo id actualiza, no duplica.
    const updated = await route.POST(req('POST', { id: draft.id, data: { projectId: s.project.id, title: 'Idea mejor', description: '' } }));
    expect(updated.status).toBe(200);
    const list = (await (await route.GET()).json()) as { rows: Array<{ id: string; title: string }> };
    expect(list.rows.map((r) => [r.id, r.title])).toEqual([[draft.id, 'Idea mejor']]);

    // Vacío no se guarda.
    expect((await route.POST(req('POST', { data: { projectId: s.project.id, title: ' ', description: '' } }))).status).toBe(400);

    // Otra persona no lo ve, no lo pisa ni lo borra.
    session.user = s.as(s.owner);
    expect(((await (await route.GET()).json()) as { rows: unknown[] }).rows).toEqual([]);
    const other = await route.POST(req('POST', { id: draft.id, data: { projectId: s.project.id, title: 'Pisado' } }));
    expect(other.status).toBe(201);
    expect(((await other.json()) as { id: string }).id).not.toBe(draft.id);
    expect((await route.DELETE(req('DELETE', undefined, `?id=${draft.id}`))).status).toBe(404);
    expect((await listDrafts(s.dev.id, s.team.id)).map((d) => d.title)).toEqual(['Idea mejor']);

    session.user = s.as(s.dev);
    expect((await route.DELETE(req('DELETE', undefined, `?id=${draft.id}`))).status).toBe(200);
    expect(await listDrafts(s.dev.id, s.team.id)).toEqual([]);
  });

  it('copia de un issue como borrador, solo si se ve el issue', async () => {
    const s = await setup();
    const issue = await createIssue(s.project.id, s.owner.id, { title: 'Original', priority: 'high', description: [{ type: 'text', text: 'pasos' }] } as never);
    expect(draftDataFromIssue(issue)).toMatchObject({ projectId: s.project.id, title: 'Original', priority: 'high', description: 'pasos', parentId: null });
    session.user = s.as(s.dev);
    const res = await route.POST(req('POST', { fromIssueId: issue.id }));
    expect(res.status).toBe(201);
    expect((await listDrafts(s.dev.id, s.team.id))[0]).toMatchObject({ title: 'Original', projectId: s.project.id });
    await setProjectVisibility(s.project.id, 'private', s.owner.id);
    expect((await route.POST(req('POST', { fromIssueId: issue.id }))).status).toBe(404);
  });

  it('los borradores son por workspace y tienen tope', async () => {
    const s = await setup();
    await saveDraft(s.dev.id, 'otro-workspace', { title: 'Allá' });
    expect(await listDrafts(s.dev.id, s.team.id)).toEqual([]);
    for (let i = 0; i < MAX_DRAFTS + 2; i++) await saveDraft(s.dev.id, s.team.id, { title: `n${i}` });
    const list = await listDrafts(s.dev.id, s.team.id);
    expect(list).toHaveLength(MAX_DRAFTS);
  });
});
