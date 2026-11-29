/**
 * Contactos internos en el Inbox de una persona: los lids que vienen de la
 * libreta de una línea cuentan solo si esa persona ve la línea en Lines. Un
 * contacto guardado solo en una línea que no ve no marca su chat como interno
 * (ni delata que está en esa libreta). Lines (el workspace) sigue mirando
 * todas. Miradas: owner, miembro sin la línea, miembro con la línea, miembro
 * que solo ve sus chats, miembro sin Lines y quien se fue. Datos inventados.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { getDb } from '@/lib/db';
import { createNumber } from '@/lib/groups';
import { updatePlatformSettings } from '@/lib/groups-access';
import { internalVersion, isInternalHandle, loadInternalSet, setInternalContact } from '@/lib/internal-contacts';
import { addMember, removeMember, setMemberApps } from '@/lib/teams';
import { workspaceWithMember } from './access-helpers';
import { makeUser } from './helpers';

beforeEach(() => {
  vi.stubEnv('GROUPS_FAKE', '1');
});

const PHONE = '15550104242';
const CLOSED_LID = '700000000001';
const OPEN_LID = '700000000002';

async function setup(label: string) {
  const w = await workspaceWithMember(label);
  const ws = w.owner.id;
  const open = await createNumber(ws, ws, { provider: 'fake', name: 'Open', visibility: 'all' });
  const closed = await createNumber(ws, ws, { provider: 'fake', name: 'Closed', visibility: 'restricted' });
  await setInternalContact(ws, ws, PHONE, true, 'Teammate');
  const now = new Date().toISOString();
  const book = getDb().prepare("INSERT INTO wa_contacts (id, app, account_id, user_id, phone, lid, updated_at) VALUES (?, 'lines', ?, ?, ?, ?, ?)");
  await book.run(crypto.randomUUID(), closed.id, ws, PHONE, CLOSED_LID, now);
  await getDb()
    .prepare("INSERT INTO wa_lid_stamps (app, scope, updated_at) VALUES ('lines', ?, ?) ON CONFLICT(app, scope) DO UPDATE SET updated_at = excluded.updated_at")
    .run(ws, now);
  return { w, ws, open, closed, book, now };
}

const lidsFor = async (ws: string, owner?: string) => [...(await loadInternalSet(ws, owner ? { inboxOwner: owner } : {})).lids].sort();

describe('lids internos en el Inbox: solo de las líneas que la persona ve', () => {
  it('el owner y Lines ven la libreta de todas las líneas; el miembro sin la línea, no', async () => {
    const s = await setup('icl-base');
    expect(await lidsFor(s.ws)).toEqual([CLOSED_LID]);
    expect(await lidsFor(s.ws, s.ws)).toEqual([CLOSED_LID]);
    const member = await loadInternalSet(s.ws, { inboxOwner: s.w.member.id });
    expect([...member.lids]).toEqual([]);
    expect(isInternalHandle(member, `${CLOSED_LID}@lid`)).toBe(false);
    // El teléfono marcado a mano sigue siendo interno para todos (es del workspace, no de una línea).
    expect(isInternalHandle(member, PHONE)).toBe(true);
    // El mismo contacto guardado también en una línea que ve: entra por esa.
    await s.book.run(crypto.randomUUID(), s.open.id, s.ws, PHONE, OPEN_LID, s.now);
    expect(await lidsFor(s.ws, s.w.member.id)).toEqual([OPEN_LID]);
    expect(await lidsFor(s.ws, s.ws)).toEqual([CLOSED_LID, OPEN_LID]);
  });

  it('con acceso a la línea entra, y la versión de lo interno de esa persona cambia', async () => {
    const s = await setup('icl-grant');
    const before = await internalVersion(s.ws, { inboxOwner: s.w.member.id });
    await getDb().prepare("INSERT INTO groups_number_access (number_id, kind, ref_id) VALUES (?, 'person', ?)").run(s.closed.id, s.w.member.id);
    expect(await lidsFor(s.ws, s.w.member.id)).toEqual([CLOSED_LID]);
    expect(await internalVersion(s.ws, { inboxOwner: s.w.member.id })).not.toBe(before);
  });

  it('quien solo ve sus chats, quien no tiene Lines y quien se fue: ninguna libreta de línea', async () => {
    const s = await setup('icl-none');
    await s.book.run(crypto.randomUUID(), s.open.id, s.ws, PHONE, OPEN_LID, s.now);
    const leaver = await makeUser('icl-none-leaver');
    await addMember(s.w.team.id, leaver.id, 'member');
    expect(await lidsFor(s.ws, leaver.id)).toEqual([OPEN_LID]);
    await removeMember(s.w.team.id, leaver.id);
    expect(await lidsFor(s.ws, leaver.id)).toEqual([]);
    await setMemberApps(s.w.team.id, s.w.friend.id, ['crm']);
    expect(await lidsFor(s.ws, s.w.friend.id)).toEqual([]);
    await updatePlatformSettings(s.ws, { labelAccess: true });
    expect(await lidsFor(s.ws, s.w.member.id)).toEqual([]);
    // Lines (sin persona) sigue con todas.
    expect(await lidsFor(s.ws)).toEqual([CLOSED_LID, OPEN_LID]);
  });
});
