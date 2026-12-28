/**
 * CRM C9: el resto de Ajustes › Datos en vivo. Con esa pestaña abierta se
 * sondea { data: true } en /api/crm/live (lib/crm-live.ts
 * dataSettingsSignature): la firma cambia con el cambio automático de etapa,
 * el formulario de alta, las vistas previas, las etiquetas de asociación, los
 * tags (nombre y color, no lo que cuentan), los equipos y, para quien los
 * administra, los permisos de campos. Por persona: lo que un member no ve (un
 * campo oculto, los permisos) no le mueve la firma. Accesos: anónimo, otro
 * workspace, member con un campo oculto, admin que no es el owner, owner.
 * Datos inventados.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { createContact, createCustomField } from '@/lib/crm';
import { MEMBER_SUBJECT, sessionFieldViewer, setFieldPermissions } from '@/lib/crm-field-perms';
import { dataSettingsSignature } from '@/lib/crm-live';
import { updateCrmSettings } from '@/lib/crm-currency';
import { setCreateForm } from '@/lib/crm-create-form';
import { setPreviewLayout } from '@/lib/crm-layouts';
import { createAssociationLabel } from '@/lib/crm-assoc-labels';
import { applyTag, createTag, updateTag } from '@/lib/crm-tags';
import { createSalesTeam, setMemberVisibility } from '@/lib/crm-visibility';
import type { SessionUser } from '@/lib/session';
import { asMember, asOwner, workspaceWithMember } from './access-helpers';

const session = vi.hoisted(() => ({ user: null as SessionUser | null }));
vi.mock('@/lib/session', async (orig) => ({ ...((await orig()) as object), getCurrentUser: async () => session.user }));
vi.mock('next/cache', () => ({ revalidatePath: () => undefined }));

const route = await import('@/app/api/crm/live/route');

beforeEach(() => {
  session.user = null;
});

const post = (body: unknown) => route.POST(new NextRequest('http://x/api/crm/live', { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json' } }));
async function data(): Promise<{ sig: string; labels: string }> {
  const res = await post({ data: true });
  expect(res.status).toBe(200);
  return (await res.json()) as { sig: string; labels: string };
}
const sig = async () => (await data()).sig;

describe('Ajustes › Datos en vivo: el resto de los paneles', () => {
  it('anónimo 401; cada panel mueve la firma del owner; etiquetar un registro no; sin cambios queda igual; trae también los nombres', async () => {
    const w = await workspaceWithMember('c9-data-live');
    const ws = w.owner.id;
    expect((await post({ data: true })).status).toBe(401);

    session.user = asOwner(w.owner);
    const first = await data();
    expect(first.labels).toEqual(expect.any(String));
    let last = first.sig;
    expect(await sig()).toBe(last);
    const moves = async (what: string, change: () => Promise<unknown>) => {
      await change();
      const next = await sig();
      expect(next, what).not.toBe(last);
      last = next;
    };
    await moves('cambio automático de etapa', () => updateCrmSettings(ws, { lifecycleAuto: false }));
    await moves('formulario de alta', () => setCreateForm(ws, 'contacts', [{ key: 'firstName', required: true }, { key: 'email' }]));
    await moves('vista previa', () => setPreviewLayout(ws, 'deals', { properties: ['amount', 'stageId'] }));
    await moves('etiqueta de asociación', () => createAssociationLabel(ws, 'contact_company', 'Exec sponsor'));
    const tag = await createTag(ws, { name: 'Renewal', color: 'crm' });
    if (!tag.ok) throw new Error('tag');
    expect(await sig()).not.toBe(last);
    last = await sig();
    await moves('tag renombrado', () => updateTag(ws, tag.tag.id, { name: 'Renewal 2027' }));
    // Lo que cuenta cada tag no: se mueve con cada registro etiquetado del workspace.
    const c = await createContact(ws, { firstName: 'Tagged', ownerId: w.friend.id });
    await applyTag(ws, tag.tag.id, 'contact', [c.id], 'add');
    expect(await sig()).toBe(last);
    const field = await createCustomField(ws, { entity: 'contacts', name: 'tier', label: 'Tier', type: 'text' });
    last = await sig();
    await moves('permiso de un campo', () => setFieldPermissions(ws, field.id, [{ subject: MEMBER_SUBJECT, access: 'read' }]));
    await moves('equipo de ventas', () => createSalesTeam(ws, { name: 'East' }));
    expect(await sig()).toBe(last);
  });

  it('member: un campo oculto en el formulario o la vista previa y los permisos no le mueven la firma; lo que ve sí; otro workspace nunca', async () => {
    const w = await workspaceWithMember('c9-data-live-member');
    const ws = w.owner.id;
    const secret = await createCustomField(ws, { entity: 'contacts', name: 'secret', label: 'Secret', type: 'text' });
    await setFieldPermissions(ws, secret.id, [{ subject: MEMBER_SUBJECT, access: 'hidden' }]);
    await setMemberVisibility(ws, 'mine');
    // Punto de partida: el formulario y la vista previa con lo que el member ve; después se suma solo el oculto.
    await setCreateForm(ws, 'contacts', [{ key: 'firstName', required: true }]);
    await setPreviewLayout(ws, 'contacts', { properties: ['email'] });

    session.user = asMember(w.owner, w.member);
    let member = await sig();
    session.user = asOwner(w.owner);
    let owner = await sig();

    const ownerOnly = async (what: string, change: () => Promise<unknown>) => {
      await change();
      session.user = asOwner(w.owner);
      const next = await sig();
      expect(next, `${what}: owner`).not.toBe(owner);
      owner = next;
      session.user = asMember(w.owner, w.member);
      expect(await sig(), `${what}: member`).toBe(member);
    };
    const both = async (what: string, change: () => Promise<unknown>) => {
      await change();
      session.user = asOwner(w.owner);
      const nextOwner = await sig();
      expect(nextOwner, `${what}: owner`).not.toBe(owner);
      owner = nextOwner;
      session.user = asMember(w.owner, w.member);
      const nextMember = await sig();
      expect(nextMember, `${what}: member`).not.toBe(member);
      member = nextMember;
    };
    await ownerOnly('campo oculto en el formulario de alta', () => setCreateForm(ws, 'contacts', [{ key: 'firstName', required: true }, { key: 'custom.secret' }]));
    await ownerOnly('campo oculto en la vista previa', () => setPreviewLayout(ws, 'contacts', { properties: ['email', 'custom.secret'] }));
    const open = await createCustomField(ws, { entity: 'deals', name: 'open', label: 'Open', type: 'text' });
    session.user = asOwner(w.owner);
    owner = await sig();
    session.user = asMember(w.owner, w.member);
    member = await sig();
    // Solo lectura sigue visible: la regla en sí no le cuenta al member (los permisos los administra el owner).
    await ownerOnly('permiso de solo lectura', () => setFieldPermissions(ws, open.id, [{ subject: MEMBER_SUBJECT, access: 'read' }]));

    // Lo que sí ve: el formulario con un campo suyo, un tag renombrado, un equipo, una etiqueta de asociación.
    await both('formulario de alta visible', () => setCreateForm(ws, 'contacts', [{ key: 'firstName', required: true }, { key: 'custom.secret' }, { key: 'jobTitle' }]));
    const tag = await createTag(ws, { name: 'Vip', color: 'crm' });
    if (!tag.ok) throw new Error('tag');
    session.user = asOwner(w.owner);
    owner = await sig();
    session.user = asMember(w.owner, w.member);
    member = await sig();
    await both('tag renombrado', () => updateTag(ws, tag.tag.id, { name: 'VIP' }));
    await both('equipo de ventas', () => createSalesTeam(ws, { name: 'West' }));
    await both('etiqueta de asociación', () => createAssociationLabel(ws, 'deal_contact', 'Signer'));

    // Otro workspace cambia lo suyo: la firma de este no se mueve.
    session.user = asMember(w.owner, w.member);
    await updateCrmSettings(w.stranger.id, { lifecycleAuto: false });
    await createAssociationLabel(w.stranger.id, 'deal_contact', 'Theirs');
    await createTag(w.stranger.id, { name: 'Theirs' });
    await createSalesTeam(w.stranger.id, { name: 'Theirs' });
    expect(await sig()).toBe(member);
  });

  it('un admin que no es el owner ve moverse la firma con los permisos, como el owner', async () => {
    const w = await workspaceWithMember('c9-data-live-admin');
    const ws = w.owner.id;
    const field = await createCustomField(ws, { entity: 'companies', name: 'arr', label: 'ARR', type: 'number' });
    session.user = asMember(w.owner, w.member, 'admin');
    const before = await sig();
    await setFieldPermissions(ws, field.id, [{ subject: MEMBER_SUBJECT, access: 'read' }]);
    expect(await sig()).not.toBe(before);
  });

  it('la función y la ruta dan la misma firma (owner y member)', async () => {
    const w = await workspaceWithMember('c9-data-live-same');
    for (const user of [asOwner(w.owner), asMember(w.owner, w.member)]) {
      session.user = user;
      expect(await dataSettingsSignature(sessionFieldViewer(user))).toBe(await sig());
    }
  });
});
