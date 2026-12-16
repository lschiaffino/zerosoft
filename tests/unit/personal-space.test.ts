import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { getDb, type UserRow } from '@/lib/db';
import { addMember, forgetPersonalSpaceCache, resolveWorkspace, setActiveTeam } from '@/lib/teams';
import { ensureWorkspace, isPersonalSpace, listMyWorkspaces, personalSpaceTarget, updateWorkspace } from '@/lib/workspace';
import { personalSpaceEnabled, personalSpaceEnabledByEnv } from '@/lib/personal-space';
import { personalSpaceHiddenFor, strandedPersonalLines } from '@/lib/personal-space-data';
import { makeUser } from './helpers';

const row = async (id: string) => (await getDb().prepare('SELECT * FROM users WHERE id = ?').get(id)) as UserRow;

/** Un workspace de equipo ("Darwin AI") con su owner y una persona más. */
async function teamWorkspace(name = 'Darwin AI') {
  const owner = await makeUser('owner');
  const ws = await ensureWorkspace(owner.id);
  await updateWorkspace(ws.id, { name, mode: 'team' });
  return { owner, ws: (await ensureWorkspace(owner.id))! };
}

describe('espacio personal oculto (PERSONAL_SPACE_ENABLED apagado)', () => {
  const before = process.env.PERSONAL_SPACE_ENABLED;
  beforeEach(() => {
    delete process.env.PERSONAL_SPACE_ENABLED;
    forgetPersonalSpaceCache();
  });
  afterEach(() => {
    if (before === undefined) delete process.env.PERSONAL_SPACE_ENABLED;
    else process.env.PERSONAL_SPACE_ENABLED = before;
  });

  it('el default es apagado; 1 o true lo prenden', async () => {
    expect(personalSpaceEnabledByEnv()).toBe(false);
    expect(await personalSpaceEnabled()).toBe(false);
    process.env.PERSONAL_SPACE_ENABLED = '1';
    expect(await personalSpaceEnabled()).toBe(true);
    process.env.PERSONAL_SPACE_ENABLED = 'true';
    expect(personalSpaceEnabledByEnv()).toBe(true);
  });

  it('un miembro de un workspace cae en él (una sola escritura) y no ve su espacio personal', async () => {
    const { owner, ws } = await teamWorkspace();
    const mate = await makeUser('mate');
    await addMember(ws.id, mate.id, 'member');
    await setActiveTeam(mate.id, null);
    const own = await ensureWorkspace(mate.id);
    expect(await isPersonalSpace(mate.id, own)).toBe(true);

    const real = await row(mate.id);
    const r = await resolveWorkspace(real, null, { hidePersonal: true });
    expect(r.owner.id).toBe(owner.id);
    expect(r.workspace.id).toBe(ws.id);
    expect(r.role).toBe('member');
    // Queda guardado (y en la fila de la request): la próxima ya no busca.
    expect((await row(mate.id)).active_team_id).toBe(ws.id);
    expect(real.active_team_id).toBe(ws.id);

    // Elegir la ficha propia por id tampoco lo deja en el personal.
    await setActiveTeam(mate.id, own.id);
    expect((await resolveWorkspace(await row(mate.id), null, { hidePersonal: true })).workspace.id).toBe(ws.id);

    const list = await listMyWorkspaces({ id: mate.id });
    expect(list.map((w) => w.teamId)).toEqual([ws.id]);
    // Si la sesión está en el propio (dos pasos o SSO del otro pendientes), se lista para no mentir.
    expect((await listMyWorkspaces({ id: mate.id }, undefined, { current: null })).map((w) => w.teamId)).toEqual([null, ws.id]);

    // Sin hidePersonal (API keys, MCP fijado al propio) se resuelve como siempre: nada cruza de espacio.
    await setActiveTeam(mate.id, null);
    const pinned = await resolveWorkspace({ ...(await row(mate.id)), active_team_id: null });
    expect(pinned.owner.id).toBe(mate.id);
    expect(pinned.workspace.id).toBe(own.id);
  });

  it('va al workspace que usó último; si no usó ninguno, al primero', async () => {
    const a = await teamWorkspace('A');
    const b = await teamWorkspace('B');
    const mate = await makeUser('mate');
    await addMember(a.ws.id, mate.id, 'member');
    await addMember(b.ws.id, mate.id, 'member');
    await getDb().prepare("UPDATE team_members SET created_at = '2026-01-01 00:00:00' WHERE team_id = ? AND user_id = ?").run(a.ws.id, mate.id);
    await getDb().prepare("UPDATE team_members SET created_at = '2026-02-01 00:00:00' WHERE team_id = ? AND user_id = ?").run(b.ws.id, mate.id);
    const own = await ensureWorkspace(mate.id);
    expect(await personalSpaceTarget(mate.id, own)).toBe(a.ws.id);
    await getDb().prepare("UPDATE team_members SET last_active_at = datetime('now') WHERE team_id = ? AND user_id = ?").run(b.ws.id, mate.id);
    expect(await personalSpaceTarget(mate.id, own)).toBe(b.ws.id);
  });

  it('sin workspace sigue en el propio, sin escribir nada', async () => {
    const solo = await makeUser('solo');
    const own = await ensureWorkspace(solo.id);
    const r = await resolveWorkspace(await row(solo.id), null, { hidePersonal: true });
    expect(r.owner.id).toBe(solo.id);
    expect(r.workspace.id).toBe(own.id);
    expect((await row(solo.id)).active_team_id).toBeNull();
    expect((await listMyWorkspaces({ id: solo.id })).map((w) => w.teamId)).toEqual([null]);
  });

  it('un guest no cuenta: sigue en su propio espacio', async () => {
    const { ws } = await teamWorkspace();
    const guest = await makeUser('guest');
    await addMember(ws.id, guest.id, 'guest');
    const r = await resolveWorkspace(await row(guest.id), null, { hidePersonal: true });
    expect(r.owner.id).toBe(guest.id);
    expect((await listMyWorkspaces({ id: guest.id })).map((w) => w.teamId)).toEqual([null]);
  });

  it('el workspace propio con gente es de equipo: su owner se queda y lo sigue viendo', async () => {
    const { owner, ws } = await teamWorkspace();
    const mate = await makeUser('mate');
    await addMember(ws.id, mate.id, 'member');
    // El owner además es miembro de otro workspace.
    const other = await teamWorkspace('Otro');
    await addMember(other.ws.id, owner.id, 'member');
    expect(await isPersonalSpace(owner.id, ws)).toBe(false);
    const r = await resolveWorkspace(await row(owner.id), null, { hidePersonal: true });
    expect(r.workspace.id).toBe(ws.id);
    expect((await listMyWorkspaces({ id: owner.id })).map((w) => w.teamId)).toEqual([null, other.ws.id]);
  });

  it('las líneas que quedaron en el espacio personal se cuentan para avisarle a la persona, sin moverlas', async () => {
    const { ws } = await teamWorkspace();
    const mate = await makeUser('mate');
    await addMember(ws.id, mate.id, 'member');
    await getDb()
      .prepare("INSERT INTO groups_numbers (id, user_id, name, provider, webhook_secret) VALUES (?, ?, 'Ventas', 'fake', 's')")
      .run(`n-${mate.id}`, mate.id);
    expect(await personalSpaceHiddenFor(mate.id)).toBe(true);
    expect(await strandedPersonalLines(mate.id)).toBe(1);
    // Sigue en su espacio, intacta.
    expect((await getDb().prepare('SELECT user_id FROM groups_numbers WHERE id = ?').get(`n-${mate.id}`)) as { user_id: string }).toEqual({ user_id: mate.id });
    // Sin workspace no hay nada oculto ni aviso.
    const solo = await makeUser('solo');
    await getDb().prepare("INSERT INTO groups_numbers (id, user_id, name, provider, webhook_secret) VALUES (?, ?, 'Mía', 'fake', 's')").run(`n-${solo.id}`, solo.id);
    expect(await personalSpaceHiddenFor(solo.id)).toBe(false);
    expect(await strandedPersonalLines(solo.id)).toBe(0);
    process.env.PERSONAL_SPACE_ENABLED = '1';
    expect(await strandedPersonalLines(mate.id)).toBe(0);
  });

  it('nada se borra: con el switch prendido el espacio personal vuelve con sus datos', async () => {
    const { ws } = await teamWorkspace();
    const mate = await makeUser('mate');
    await addMember(ws.id, mate.id, 'member');
    process.env.PERSONAL_SPACE_ENABLED = '1';
    expect((await listMyWorkspaces({ id: mate.id })).map((w) => w.teamId)).toEqual([null, ws.id]);
    await setActiveTeam(mate.id, null);
    const r = await resolveWorkspace(await row(mate.id), null, { hidePersonal: !(await personalSpaceEnabled()) });
    expect(r.owner.id).toBe(mate.id);
  });
});
