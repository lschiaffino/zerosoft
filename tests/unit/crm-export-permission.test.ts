/**
 * CRM: el permiso de exportar (`crm.export`) para quien no es admin. Sin el
 * permiso un member no exporta (403); con él exporta contactos, empresas,
 * deals, actividades y reuniones, pero solo lo que ve (su alcance de
 * registros). Un guest nunca exporta, aunque tenga el permiso guardado, ni un
 * member al que le sacaron el CRM. Owner y admins, por su rol. Datos inventados.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { getDb, type UserRow } from '@/lib/db';
import { addMember, resolveWorkspace, setMemberApps, setMemberCapabilities } from '@/lib/teams';
import { ensureWorkspace } from '@/lib/workspace';
import { blockedAppsFor } from '@/lib/workspace-apps';
import { createContact } from '@/lib/crm';
import { setMemberVisibility } from '@/lib/crm-visibility';
import { capabilityDef, hasCapability } from '@/lib/capabilities';
import { canExportCrm } from '@/lib/crm-export-access';
import type { SessionUser } from '@/lib/session';
import { makeUser } from './helpers';

const session = vi.hoisted(() => ({ user: null as SessionUser | null }));
vi.mock('@/lib/session', async (orig) => ({ ...((await orig()) as object), getCurrentUser: async () => session.user }));
vi.mock('next/cache', () => ({ revalidatePath: () => undefined }));

const exporter = await import('@/app/api/crm/export/route');
const meetings = await import('@/app/api/crm/meetings/export/route');

beforeEach(() => {
  session.user = null;
  vi.stubEnv('RATE_LIMIT_DISABLED', 'true');
});

const uid = () => Math.random().toString(36).slice(2, 8);

async function load(id: string): Promise<UserRow> {
  return (await getDb().prepare('SELECT * FROM users WHERE id = ?').get(id)) as UserRow;
}

/** La sesión como la arma el login: rol, apps, permisos y apps cortadas del workspace. */
async function actAs(owner: UserRow, person: UserRow): Promise<SessionUser> {
  const workspace = await ensureWorkspace(owner.id);
  if (person.id === owner.id) {
    return { ...(await load(owner.id)), role: 'owner', apps: '*', caps: [], blockedApps: [], team: null, workspace } as unknown as SessionUser;
  }
  await getDb().prepare('UPDATE users SET active_team_id = ? WHERE id = ?').run(workspace.id, person.id);
  const real = await load(person.id);
  const r = await resolveWorkspace(real);
  const blockedApps = await blockedAppsFor({ ownerId: r.owner.id, personId: person.id, role: r.role, email: real.email });
  return { ...(await load(r.owner.id)), actingUser: real, role: r.role, apps: r.apps, caps: r.caps, blockedApps, team: null, workspace: r.workspace } as unknown as SessionUser;
}

async function cast() {
  const owner = await makeUser('exp-own');
  const team = await ensureWorkspace(owner.id);
  const ema = await makeUser('exp-ema');
  const max = await makeUser('exp-max');
  await addMember(team.id, ema.id, 'member', { apps: '*' });
  await addMember(team.id, max.id, 'member', { apps: '*' });
  await setMemberCapabilities(team.id, ema.id, ['crm.export']);
  return { owner, team, ema, max };
}

const get = (qs: string) => exporter.GET(new NextRequest(`http://x/api/crm/export?${qs}`));
const getMeetings = () => meetings.GET(new NextRequest('http://x/api/crm/meetings/export'));

describe('permiso crm.export', () => {
  it('es un permiso propio del CRM que se confirma al darlo; owner y admin lo tienen por su rol', () => {
    expect(capabilityDef('crm.export')).toMatchObject({ app: 'crm', kind: 'custom', confirmGrant: true });
    expect(hasCapability({ role: 'admin' }, 'crm.export')).toBe(true);
    expect(hasCapability({ role: 'member', caps: [] }, 'crm.export')).toBe(false);
    expect(hasCapability({ role: 'member', caps: ['crm.export'] }, 'crm.export')).toBe(true);
    expect(hasCapability({ role: 'guest', caps: ['crm.export'] }, 'crm.export')).toBe(false);
  });

  it('sin permiso 403; con permiso exporta solo lo que ve; guest y member sin CRM 403; owner todo', async () => {
    const c = await cast();
    const ws = c.owner.id;
    const tag = uid();
    await createContact(ws, { firstName: 'Ownerrow', lastName: tag, email: `own-${tag}@example.test`, ownerId: c.owner.id });
    await createContact(ws, { firstName: 'Emarow', lastName: tag, email: `ema-${tag}@example.test`, ownerId: c.ema.id });
    await setMemberVisibility(ws, 'mine');

    expect((await get('entity=contacts')).status).toBe(401);

    session.user = await actAs(c.owner, c.max);
    expect(canExportCrm(session.user)).toBe(false);
    expect((await get('entity=contacts')).status).toBe(403);
    expect((await getMeetings()).status).toBe(403);

    session.user = await actAs(c.owner, c.ema);
    expect(canExportCrm(session.user)).toBe(true);
    for (const entity of ['contacts', 'companies', 'deals', 'activities']) {
      expect((await get(`entity=${entity}`)).status, entity).toBe(200);
    }
    const csv = await (await get('entity=contacts')).text();
    expect(csv).toContain(`ema-${tag}@example.test`);
    expect(csv).not.toContain(`own-${tag}@example.test`);
    const json = (await (await get('entity=contacts&format=json')).json()) as Array<{ email: string }>;
    expect(json.map((r) => r.email).filter((e) => e.endsWith(`${tag}@example.test`))).toEqual([`ema-${tag}@example.test`]);
    expect((await getMeetings()).status).toBe(200);

    // Un guest con el permiso guardado: no vale.
    session.user = { ...(await actAs(c.owner, c.ema)), role: 'guest' } as SessionUser;
    expect((await get('entity=contacts')).status).toBe(403);

    // Sin el CRM, el permiso no vale.
    await setMemberApps(c.team.id, c.ema.id, ['groups']);
    session.user = await actAs(c.owner, c.ema);
    expect((await get('entity=contacts')).status).toBe(403);

    session.user = await actAs(c.owner, c.owner);
    const all = await (await get('entity=contacts')).text();
    expect(all).toContain(`own-${tag}@example.test`);
    expect(all).toContain(`ema-${tag}@example.test`);
  });
});
