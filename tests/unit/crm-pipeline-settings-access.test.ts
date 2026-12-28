/**
 * CRM: la configuración de pipelines y etapas es de owners y admins, como en
 * HubSpot. Crear o renombrar un pipeline, sumar etapas, ordenarlas y cambiar
 * sus ajustes (nombre, probabilidad, ganado/perdido, días para estancarse,
 * propiedades obligatorias) responde 403 a miembros, invitados y personas de
 * solo lectura, en la API y no solo en la UI. Mirar los pipelines sigue
 * abierto. Acceso: anónimo, otro workspace, miembro, invitado, admin y owner.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { createPipeline, createStage, listPipelinesWithStages } from '@/lib/crm';
import { getDb, type CrmPipelineRow, type CrmStageRow } from '@/lib/db';
import type { SessionUser } from '@/lib/session';
import { asMember, asOwner, workspaceWithMember } from './access-helpers';

const session = vi.hoisted(() => ({ user: null as SessionUser | null }));
vi.mock('@/lib/session', async (orig) => ({ ...((await orig()) as object), getCurrentUser: async () => session.user }));
vi.mock('next/cache', () => ({ revalidatePath: () => undefined }));

const pipelinesRoute = await import('@/app/api/crm/pipelines/route');
const pipelineRoute = await import('@/lib/routes/crm/pipelines/[id]/route');
const stagesRoute = await import('@/lib/routes/crm/pipelines/[id]/stages/route');
const reorderRoute = await import('@/lib/routes/crm/pipelines/[id]/stages/reorder/route');
const stageRoute = await import('@/lib/routes/crm/stages/[id]/route');

beforeEach(() => {
  session.user = null;
});

const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
const req = (url: string, method: string, body?: unknown) =>
  new NextRequest(url, {
    method,
    headers: { 'content-type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  }) as never;

async function setup(label: string) {
  const w = await workspaceWithMember(label);
  const p = await createPipeline(w.owner.id, 'Sales');
  const a = (await createStage(w.owner.id, p.id, { name: 'A', probability: 10 }))!;
  const b = (await createStage(w.owner.id, p.id, { name: 'B', probability: 20 }))!;
  const who: Record<string, SessionUser | null> = {
    anonymous: null,
    other_workspace: asOwner(w.stranger),
    member: { ...asMember(w.owner, w.member), workspace: w.team } as SessionUser,
    guest: { ...asMember(w.owner, w.friend, 'guest'), workspace: w.team } as SessionUser,
    admin: { ...asMember(w.owner, w.friend, 'admin'), workspace: w.team } as SessionUser,
    owner: { ...asOwner(w.owner), workspace: w.team } as SessionUser,
  };
  return { w, p, a, b, who };
}

const pipelineRow = async (id: string) => (await getDb().prepare('SELECT * FROM crm_pipelines WHERE id = ?').get(id)) as CrmPipelineRow;
const stageRow = async (id: string) => (await getDb().prepare('SELECT * FROM crm_stages WHERE id = ?').get(id)) as CrmStageRow;
const stageIds = async (pipelineId: string) =>
  ((await getDb().prepare('SELECT id FROM crm_stages WHERE pipeline_id = ? ORDER BY position ASC').all(pipelineId)) as Array<{ id: string }>).map(
    (r) => r.id,
  );

describe('configuración de pipelines y etapas: solo owners y admins', () => {
  it('renombrar el pipeline', async () => {
    const s = await setup('pls-rename');
    const out: Record<string, number> = {};
    for (const [name, user] of Object.entries(s.who)) {
      session.user = user;
      out[name] = (await pipelineRoute.PATCH(req(`http://t/api/crm/pipelines/${s.p.id}`, 'PATCH', { name: `By ${name}` }), ctx(s.p.id))).status;
    }
    expect(out).toEqual({ anonymous: 401, other_workspace: 404, member: 403, guest: 403, admin: 200, owner: 200 });
    expect((await pipelineRow(s.p.id)).name).toBe('By owner');
  });

  it('ajustes de la etapa: nombre, probabilidad, ganado/perdido, estancado y obligatorias', async () => {
    const s = await setup('pls-stage');
    const bodies = [
      { name: 'Renamed' },
      { probability: 90 },
      { isWon: true },
      { isLost: true },
      { rottingDays: 7 },
      { requiredFields: ['amount'] },
    ];
    for (const who of ['member', 'guest'] as const) {
      session.user = s.who[who];
      for (const body of bodies) {
        const res = await stageRoute.PATCH(req(`http://t/api/crm/stages/${s.a.id}`, 'PATCH', body), ctx(s.a.id));
        expect(res.status, `${who} ${JSON.stringify(body)}`).toBe(403);
      }
    }
    const untouched = await stageRow(s.a.id);
    expect(untouched).toMatchObject({ name: 'A', probability: 10, is_won: 0, is_lost: 0 });
    expect(untouched.rotting_days ?? null).toBeNull();

    session.user = null;
    expect((await stageRoute.PATCH(req(`http://t/api/crm/stages/${s.a.id}`, 'PATCH', { probability: 5 }), ctx(s.a.id))).status).toBe(401);
    session.user = s.who.other_workspace;
    expect((await stageRoute.PATCH(req(`http://t/api/crm/stages/${s.a.id}`, 'PATCH', { probability: 5 }), ctx(s.a.id))).status).toBe(404);

    session.user = s.who.admin;
    expect((await stageRoute.PATCH(req(`http://t/api/crm/stages/${s.a.id}`, 'PATCH', { probability: 55 }), ctx(s.a.id))).status).toBe(200);
    session.user = s.who.owner;
    expect((await stageRoute.PATCH(req(`http://t/api/crm/stages/${s.a.id}`, 'PATCH', { requiredFields: ['amount'] }), ctx(s.a.id))).status).toBe(200);
    const after = await stageRow(s.a.id);
    expect(after.probability).toBe(55);
    expect(JSON.parse(after.required_fields ?? '[]')).toEqual(['amount']);
  });

  it('sumar y ordenar etapas', async () => {
    const s = await setup('pls-add');
    const add: Record<string, number> = {};
    const reorder: Record<string, number> = {};
    for (const [name, user] of Object.entries(s.who)) {
      session.user = user;
      add[name] = (await stagesRoute.POST(req(`http://t/api/crm/pipelines/${s.p.id}/stages`, 'POST', { name: `S ${name}` }), ctx(s.p.id))).status;
      const ids = await stageIds(s.p.id);
      reorder[name] = (
        await reorderRoute.POST(req(`http://t/api/crm/pipelines/${s.p.id}/stages/reorder`, 'POST', { stageIds: [...ids].reverse() }), ctx(s.p.id))
      ).status;
    }
    expect(add).toEqual({ anonymous: 401, other_workspace: 404, member: 403, guest: 403, admin: 201, owner: 201 });
    expect(reorder).toEqual({ anonymous: 401, other_workspace: 404, member: 403, guest: 403, admin: 200, owner: 200 });
    const names = (await listPipelinesWithStages(s.w.owner.id)).find((p) => p.id === s.p.id)!.stages.map((x) => x.name);
    expect(names).not.toContain('S member');
    expect(names).not.toContain('S guest');
    expect(names).toEqual(expect.arrayContaining(['S admin', 'S owner']));
  });

  it('crear un pipeline; mirarlos sigue abierto a todo el equipo', async () => {
    const s = await setup('pls-create');
    const out: Record<string, number> = {};
    for (const name of ['anonymous', 'member', 'guest', 'admin', 'owner'] as const) {
      session.user = s.who[name];
      out[name] = (await pipelinesRoute.POST(req('http://t/api/crm/pipelines', 'POST', { name: `P ${name}` }))).status;
    }
    expect(out).toEqual({ anonymous: 401, member: 403, guest: 403, admin: 201, owner: 201 });
    const names = (await listPipelinesWithStages(s.w.owner.id)).map((p) => p.name);
    expect(names).not.toContain('P member');
    expect(names).toEqual(expect.arrayContaining(['P admin', 'P owner']));

    session.user = s.who.member;
    const list = await pipelinesRoute.GET();
    expect(list.status).toBe(200);
    expect(((await list.json()) as { rows: Array<{ id: string }> }).rows.map((r) => r.id)).toContain(s.p.id);
  });
});
