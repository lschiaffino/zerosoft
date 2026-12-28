/**
 * CRM C9: edición en masa de una propiedad propia de fecha y hora. La barra
 * la ofrece con un datetime-local y manda el instante en UTC; la ruta lo
 * guarda tal cual en cada registro que la persona ve. Accesos: anónimo, otro
 * workspace, member que no ve el registro, owner; un valor que no es una fecha
 * no se guarda. Datos inventados.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { createContact, createCustomField } from '@/lib/crm';
import { getDb } from '@/lib/db';
import { setMemberVisibility } from '@/lib/crm-visibility';
import { customBulkFields } from '@/components/crm/bulkFields';
import type { SessionUser } from '@/lib/session';
import { asMember, asOwner, workspaceWithMember } from './access-helpers';

const session = vi.hoisted(() => ({ user: null as SessionUser | null }));
vi.mock('@/lib/session', async (orig) => ({ ...((await orig()) as object), getCurrentUser: async () => session.user }));
vi.mock('next/cache', () => ({ revalidatePath: () => undefined }));

const contactsBulk = await import('@/app/api/crm/contacts/bulk/route');

beforeEach(() => {
  session.user = null;
});

const post = (body: unknown) =>
  contactsBulk.POST(new NextRequest('http://test.local/api/crm/contacts/bulk', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }));
const kickoffOf = async (id: string) =>
  (JSON.parse(((await getDb().prepare('SELECT custom FROM crm_contacts WHERE id = ?').get(id)) as { custom: string }).custom) as { kickoff_at?: string }).kickoff_at;

describe('edición en masa: fecha y hora', () => {
  it('la barra ofrece la propiedad de fecha y hora como datetime', () => {
    const fields = customBulkFields(
      [
        { id: '1', user_id: 'w', entity: 'contacts', name: 'kickoff_at', label: 'Kickoff', type: 'datetime', options: '[]', position: 0 },
        { id: '2', user_id: 'w', entity: 'contacts', name: 'due', label: 'Due', type: 'date', options: '[]', position: 1 },
      ],
      { yes: 'Yes', no: 'No' },
    );
    expect(fields.map((f) => [f.key, f.type])).toEqual([
      ['custom:kickoff_at', 'datetime'],
      ['custom:due', 'date'],
    ]);
  });

  it('anónimo 401; otro workspace y un member que no ve el registro no cambian nada; el owner guarda el instante', async () => {
    const w = await workspaceWithMember('c9-bulk-dt');
    const ws = w.owner.id;
    await createCustomField(ws, { entity: 'contacts', name: 'kickoff_at', label: 'Kickoff', type: 'datetime' });
    const a = await createContact(ws, { firstName: 'Bulk A', ownerId: w.friend.id });
    const b = await createContact(ws, { firstName: 'Bulk B', ownerId: w.member.id });
    const body = { action: 'set_property', ids: [a.id, b.id], field: 'custom:kickoff_at', value: '2026-12-01T14:30:00.000Z' };

    expect((await post(body)).status).toBe(401);

    session.user = asOwner(w.stranger);
    const other = await post(body);
    expect(((await other.json()) as { count: number }).count ?? 0).toBe(0);
    expect(await kickoffOf(a.id)).toBeUndefined();

    // Member con "solo los suyos": solo cambia el suyo.
    await setMemberVisibility(ws, 'mine');
    session.user = asMember(w.owner, w.member);
    const mine = await post(body);
    expect(mine.status).toBe(200);
    expect(await kickoffOf(b.id)).toBe('2026-12-01T14:30:00.000Z');
    expect(await kickoffOf(a.id)).toBeUndefined();

    session.user = asOwner(w.owner);
    expect((await post({ ...body, value: '2026-12-02T09:00:00.000Z' })).status).toBe(200);
    expect(await kickoffOf(a.id)).toBe('2026-12-02T09:00:00.000Z');
    // Un valor que no es una fecha: no se guarda.
    const bad = await post({ ...body, value: 'tomorrow' });
    expect(bad.status).toBe(400);
    expect(await kickoffOf(a.id)).toBe('2026-12-02T09:00:00.000Z');
    // Vacío: queda sin valor en los dos (null, como el resto de la edición en masa).
    expect((await post({ ...body, value: null })).status).toBe(200);
    expect(await kickoffOf(a.id)).toBeNull();
    expect(await kickoffOf(b.id)).toBeNull();
  });
});
