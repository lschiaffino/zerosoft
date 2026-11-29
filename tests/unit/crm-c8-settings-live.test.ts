/**
 * CRM C8: Ajustes › Datos en vivo para otro admin. La firma de ajustes de
 * /api/crm/live (lib/crm-live.ts settingsSignature) también cambia cuando se
 * crea, cambia o borra una propiedad propia, así otra pestaña (Ajustes › Datos
 * de otro admin, tablas, fichas) recarga sola. Por persona: una propiedad
 * oculta para un member no le mueve la firma, ni cuando cambia. Accesos:
 * anónimo, owner, member con un campo oculto, otro workspace. Datos inventados.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { createCustomField, deleteCustomField, updateCustomField } from '@/lib/crm';
import { MEMBER_SUBJECT, setFieldPermissions } from '@/lib/crm-field-perms';
import type { SessionUser } from '@/lib/session';
import { asMember, asOwner, workspaceWithMember } from './access-helpers';

const session = vi.hoisted(() => ({ user: null as SessionUser | null }));
vi.mock('@/lib/session', async (orig) => ({ ...((await orig()) as object), getCurrentUser: async () => session.user }));
vi.mock('next/cache', () => ({ revalidatePath: () => undefined }));

const route = await import('@/app/api/crm/live/route');

beforeEach(() => {
  session.user = null;
});

async function settings(): Promise<string> {
  const res = await route.POST(new NextRequest('http://x/api/crm/live', { method: 'POST', body: JSON.stringify({ settings: true }), headers: { 'content-type': 'application/json' } }));
  expect(res.status).toBe(200);
  return ((await res.json()) as { labels: string }).labels;
}

describe('Ajustes › Datos en vivo: propiedades propias', () => {
  it('anónimo 401; crear, renombrar y borrar una propiedad mueve la firma', async () => {
    const w = await workspaceWithMember('c8-live-fields');
    const ws = w.owner.id;
    const anon = await route.POST(new NextRequest('http://x/api/crm/live', { method: 'POST', body: JSON.stringify({ settings: true }), headers: { 'content-type': 'application/json' } }));
    expect(anon.status).toBe(401);

    session.user = asOwner(w.owner);
    const base = await settings();
    const field = await createCustomField(ws, { entity: 'contacts', name: 'plan', label: 'Plan', type: 'text' });
    const created = await settings();
    expect(created).not.toBe(base);
    await updateCustomField(ws, field.id, { label: 'Plan tier' });
    const renamed = await settings();
    expect(renamed).not.toBe(created);
    expect(await settings()).toBe(renamed);
    await deleteCustomField(ws, field.id);
    expect(await settings()).toBe(base);
  });

  it('member: una propiedad oculta para él no le mueve la firma; al owner sí; otro workspace nunca', async () => {
    const w = await workspaceWithMember('c8-live-hidden');
    const ws = w.owner.id;
    const secret = await createCustomField(ws, { entity: 'contacts', name: 'secret', label: 'Secret', type: 'text' });
    await setFieldPermissions(ws, secret.id, [{ subject: MEMBER_SUBJECT, access: 'hidden' }]);

    session.user = asMember(w.owner, w.member);
    const member = await settings();
    session.user = asOwner(w.owner);
    const owner = await settings();

    await updateCustomField(ws, secret.id, { label: 'Secret renamed' });
    expect(await settings()).not.toBe(owner);
    session.user = asMember(w.owner, w.member);
    expect(await settings()).toBe(member);

    // Una que sí ve: le mueve la firma.
    await createCustomField(ws, { entity: 'contacts', name: 'visible', label: 'Visible', type: 'text' });
    const afterVisible = await settings();
    expect(afterVisible).not.toBe(member);

    // Otro workspace crea una propiedad: la de este no se mueve.
    await createCustomField(w.stranger.id, { entity: 'contacts', name: 'theirs', label: 'Theirs', type: 'text' });
    expect(await settings()).toBe(afterVisible);
  });
});
