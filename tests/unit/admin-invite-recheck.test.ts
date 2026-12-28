import { beforeEach, describe, expect, it, vi } from 'vitest';
import { getDb, type TeamInviteRow } from '@/lib/db';
import { acceptInvite, addMember, createInvite, removeMember, setMemberApps, setMemberRole } from '@/lib/teams';
import { ensureWorkspace, getMembership } from '@/lib/workspace';
import { resendInvite } from '@/lib/workspace-invites';
import { makeUser } from './helpers';

/**
 * Las invitaciones de un admin valen mientras quien la hizo pueda hacerla hoy
 * (como las delegadas): si lo sacaron, lo bajaron a member, perdió la app o
 * no tiene dos pasos en un workspace que los pide, no sirven. Las del owner,
 * siempre. Otro admin que la reenvía se hace cargo.
 */
beforeEach(() => {
  vi.stubEnv('RATE_LIMIT_DISABLED', 'true');
});

async function cast() {
  const owner = await makeUser('own');
  const team = await ensureWorkspace(owner.id);
  const admin = await makeUser('adm');
  const admin2 = await makeUser('adm2');
  await addMember(team.id, admin.id, 'admin');
  await addMember(team.id, admin2.id, 'admin');
  return { owner, team, admin, admin2 };
}

async function invite(teamId: string, by: string, email: string, opts: Parameters<typeof createInvite>[3] = {}) {
  return createInvite(teamId, email, by, { role: 'member', apps: ['crm'], ...opts });
}

const reload = async (id: string) => (await getDb().prepare('SELECT * FROM team_invites WHERE id = ?').get(id)) as TeamInviteRow;

describe('invitaciones de admins al aceptarlas', () => {
  it('valen mientras el admin sigue y puede darlas', async () => {
    const c = await cast();
    const inv = await invite(c.team.id, c.admin.id, 'a1@air-test.io');
    const n = await makeUser('n');
    expect(await acceptInvite(inv, n.id)).not.toBeNull();
    expect((await getMembership(c.team, n.id))?.apps).toEqual(['crm']);
  });

  it('no valen si lo sacaron, si lo bajaron a member o si perdió la app', async () => {
    const c = await cast();
    const a = await invite(c.team.id, c.admin.id, 'b1@air-test.io');
    const b = await invite(c.team.id, c.admin2.id, 'b2@air-test.io');
    const g = await invite(c.team.id, c.admin2.id, 'b3@air-test.io', { role: 'guest', apps: [] });
    await removeMember(c.team.id, c.admin.id);
    expect(await acceptInvite(a, (await makeUser('n1')).id)).toBeNull();
    await setMemberRole(c.team.id, c.admin2.id, 'member');
    expect(await acceptInvite(b, (await makeUser('n2')).id)).toBeNull();
    expect(await acceptInvite(g, (await makeUser('n3')).id)).toBeNull();
    const c2 = await cast();
    const d = await invite(c2.team.id, c2.admin.id, 'b4@air-test.io');
    await setMemberApps(c2.team.id, c2.admin.id, ['track']);
    expect(await acceptInvite(d, (await makeUser('n4')).id)).toBeNull();
    // Un guest lo puede invitar cualquier admin que siga.
    const e = await invite(c2.team.id, c2.admin.id, 'b5@air-test.io', { role: 'guest', apps: [] });
    expect(await acceptInvite(e, (await makeUser('n5')).id)).not.toBeNull();
  });

  it('una invitación de admin hecha por un admin nunca vale (solo el owner nombra admins)', async () => {
    const c = await cast();
    // Dato raro guardado (la ruta no lo deja): no se acepta.
    const inv = await invite(c.team.id, c.admin.id, 'c1@air-test.io', { role: 'admin', apps: '*' });
    expect(await acceptInvite(inv, (await makeUser('n')).id)).toBeNull();
    const own = await invite(c.team.id, c.owner.id, 'c2@air-test.io', { role: 'admin', apps: '*' });
    expect(await acceptInvite(own, (await makeUser('m')).id)).not.toBeNull();
  });

  it('dos pasos: si el workspace los exige y el admin no los tiene, no vale', async () => {
    const c = await cast();
    const inv = await invite(c.team.id, c.admin.id, 'd1@air-test.io');
    await getDb().prepare('UPDATE teams SET require_mfa = 1 WHERE id = ?').run(c.team.id);
    const n = await makeUser('n');
    expect(await acceptInvite(inv, n.id)).toBeNull();
    await getDb().prepare("UPDATE users SET mfa_enabled_at = datetime('now') WHERE id = ?").run(c.admin.id);
    expect(await acceptInvite(inv, n.id)).not.toBeNull();
  });

  it('las del owner valen siempre; las viejas sin invited_by, como antes', async () => {
    const c = await cast();
    const inv = await invite(c.team.id, c.owner.id, 'e1@air-test.io', { apps: '*' });
    expect(await acceptInvite(inv, (await makeUser('n')).id)).not.toBeNull();
    const old = await invite(c.team.id, '', 'e2@air-test.io');
    expect(await acceptInvite(old, (await makeUser('m')).id)).not.toBeNull();
  });

  it('otro admin que la reenvía se hace cargo: vuelve a servir', async () => {
    const c = await cast();
    const inv = await invite(c.team.id, c.admin.id, 'f1@air-test.io', { anyEmail: true });
    expect(Number((await reload(inv.id)).any_email)).toBe(1);
    await removeMember(c.team.id, c.admin.id);
    expect(await acceptInvite(await reload(inv.id), (await makeUser('x')).id)).toBeNull();
    const res = await resendInvite({ team: c.team, inviteId: inv.id, inviter: { id: c.admin2.id, name: 'A2', email: 'a2@x.io' }, base: 'http://localhost' });
    expect('error' in res).toBe(false);
    const fresh = await reload(inv.id);
    expect(fresh.invited_by).toBe(c.admin2.id);
    expect(Number(fresh.delegated ?? 0)).toBe(0);
    expect(Number(fresh.any_email ?? 0)).toBe(0);
    expect(await acceptInvite(fresh, (await makeUser('y')).id)).not.toBeNull();
  });
});
