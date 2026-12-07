/**
 * CRM: las propiedades obligatorias de una etapa y los campos propios ocultos.
 * Un miembro que tiene oculto un campo no lo ve nombrado en la respuesta del
 * PATCH de la etapa ni puede cambiarla (los ajustes de etapa son de owners y
 * admins). Acceso: anónimo, otro workspace, miembro y owner. Datos inventados.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { createCustomField, createPipeline, createStage, updateStage } from '@/lib/crm';
import { MEMBER_SUBJECT, setFieldPermissions } from '@/lib/crm-field-perms';
import { getDb } from '@/lib/db';
import type { SessionUser } from '@/lib/session';
import { asMember, asOwner, roles, workspaceWithMember } from './access-helpers';

const session = vi.hoisted(() => ({ user: null as SessionUser | null }));
vi.mock('@/lib/session', async (orig) => ({ ...((await orig()) as object), getCurrentUser: async () => session.user }));
vi.mock('next/cache', () => ({ revalidatePath: () => undefined }));

const stageRoute = await import('@/lib/routes/crm/stages/[id]/route');

beforeEach(() => {
  session.user = null;
});

const uid = () => Math.random().toString(36).slice(2, 8);
const patch = (id: string, body: unknown) =>
  stageRoute.PATCH(
    new NextRequest(`http://t/api/crm/stages/${id}`, { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }) as never,
    { params: Promise.resolve({ id }) },
  );
const stored = async (id: string) =>
  JSON.parse(((await getDb().prepare('SELECT required_fields FROM crm_stages WHERE id = ?').get(id)) as { required_fields: string }).required_fields) as string[];

async function setup(label: string) {
  const w = await workspaceWithMember(label);
  const owner = { ...asOwner(w.owner), workspace: w.team } as SessionUser;
  const member = { ...asMember(w.owner, w.member), workspace: w.team } as SessionUser;
  const secret = await createCustomField(w.owner.id, { entity: 'deals', name: `margin_${uid()}`, label: 'Internal margin', type: 'number' });
  await setFieldPermissions(w.owner.id, secret.id, [{ subject: MEMBER_SUBJECT, access: 'hidden' }]);
  const p = await createPipeline(w.owner.id, 'Sales');
  const stage = (await createStage(w.owner.id, p.id, { name: 'Proposal' }))!;
  await updateStage(w.owner.id, stage.id, { requiredFields: ['amount', `custom:${secret.name}`] });
  return { w, owner, member, secret, stage };
}

describe('PATCH /api/crm/stages/[id] con campos ocultos', () => {
  // Los ajustes de la etapa son de owners y admins (como en HubSpot): un miembro recibe 403,
  // no ve el campo oculto en la respuesta y no cambia nada.
  it('miembro: 403 sin nombrar el campo oculto y sin tocar lo guardado', async () => {
    const s = await setup('stage-hidden-member');
    session.user = s.member;
    const res = await patch(s.stage.id, { requiredFields: ['closeDate', 'custom:_private'] });
    expect(res.status).toBe(403);
    expect(await res.text()).not.toContain(s.secret.name);
    expect(await stored(s.stage.id)).toEqual(['amount', `custom:${s.secret.name}`]);
  });

  it('miembro: tampoco puede sumar el campo oculto por su nombre', async () => {
    const s = await setup('stage-hidden-add');
    await updateStage(s.w.owner.id, s.stage.id, { requiredFields: ['amount'] });
    session.user = s.member;
    expect((await patch(s.stage.id, { requiredFields: ['amount', `custom:${s.secret.name}`] })).status).toBe(403);
    expect(await stored(s.stage.id)).toEqual(['amount']);
  });

  it('owner: ve y cambia todo', async () => {
    const s = await setup('stage-hidden-owner');
    session.user = s.owner;
    const res = await patch(s.stage.id, { requiredFields: ['amount'] });
    expect(res.status).toBe(200);
    expect(await stored(s.stage.id)).toEqual(['amount']);
  });

  it('acceso: anónimo 401, otro workspace 404', async () => {
    const s = await setup('stage-hidden-acl');
    const out: Record<string, number> = {};
    for (const r of roles(s.w).filter((x) => x.name === 'anonymous' || x.name === 'other_workspace')) {
      session.user = r.user;
      out[r.name] = (await patch(s.stage.id, { requiredFields: ['amount'] })).status;
    }
    expect(out).toEqual({ anonymous: 401, other_workspace: 404 });
    expect(await stored(s.stage.id)).toEqual(['amount', `custom:${s.secret.name}`]);
  });
});
