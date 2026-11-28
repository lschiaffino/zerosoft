import { describe, expect, it } from 'vitest';
import { addMember, createTeam } from '@/lib/teams';
import { createIssue, createProject } from '@/lib/track-data';
import { addProjectAccess, runAsTrackViewer, setGuest, setProjectVisibility } from '@/lib/track-access';
import { createRelease, deleteRelease, updateRelease } from '@/lib/track-releases';
import { projectLiveSignatures, projectReleaseSignature, projectSignature, workspaceLiveSignatures, workspaceSignature } from '@/lib/track-ux';
import { groupDropTarget } from '@/lib/track-views';
import { makeUser } from './helpers';

describe('Track: releases en vivo y como destino de arrastre', () => {
  it('crear, renombrar o borrar un release cambia la firma del team y del workspace (y no la de otro workspace)', async () => {
    const owner = await makeUser('rl-own');
    const other = await makeUser('rl-oth');
    const team = await createTeam(owner.id, 'Acme');
    const web = await createProject(owner.id, team.id, { name: 'Web', slug: `rl-${crypto.randomUUID().slice(0, 6)}` });
    const theirs = await createProject(other.id, null, { name: 'Theirs', slug: `rt-${crypto.randomUUID().slice(0, 6)}` });
    const sigs = async () => [await projectSignature(web.id), await workspaceSignature(team.id, owner.id), await workspaceSignature(null, other.id)];
    const s0 = await sigs();
    const r = await createRelease(web.id, owner.id, { name: 'Mobile' });
    const s1 = await sigs();
    expect(s1[0]).not.toBe(s0[0]);
    expect(s1[1]).not.toBe(s0[1]);
    expect(s1[2]).toBe(s0[2]);
    // Renombrar (updated_at nuevo) también.
    await new Promise((res) => setTimeout(res, 5));
    await updateRelease(r.id, { name: 'Mobile 2' });
    const s2 = await sigs();
    expect(s2[0]).not.toBe(s1[0]);
    expect(s2[1]).not.toBe(s1[1]);
    await deleteRelease(r.id);
    const s3 = await sigs();
    expect(s3[0]).not.toBe(s2[0]);
    // Otro workspace no se entera de nada de esto.
    await createRelease(theirs.id, other.id, { name: 'Theirs 1' });
    expect((await sigs())[1]).toBe(s3[1]);
  });

  it('privacidad: lo de un team privado no mueve la firma del workspace de quien no lo ve (miembro sin acceso, invitado)', async () => {
    const owner = await makeUser('rl-pown');
    const member = await makeUser('rl-pmem');
    const insider = await makeUser('rl-pins');
    const guest = await makeUser('rl-pgst');
    const team = await createTeam(owner.id, 'Acme');
    for (const u of [member, insider, guest]) await addMember(team.id, u.id);
    const open = await createProject(owner.id, team.id, { name: 'Open', slug: `ro-${crypto.randomUUID().slice(0, 6)}` });
    const secret = await createProject(owner.id, team.id, { name: 'Secret', slug: `rs-${crypto.randomUUID().slice(0, 6)}` });
    const other = await createProject(owner.id, team.id, { name: 'Other', slug: `rx-${crypto.randomUUID().slice(0, 6)}` });
    await setProjectVisibility(secret.id, 'private', owner.id);
    await addProjectAccess(secret.id, insider.id, owner.id);
    await setGuest(team.id, guest.email, [open.id], owner.id);
    const as = (who: string) => runAsTrackViewer(who, () => workspaceLiveSignatures(team.id, owner.id), 'app');
    const all = async () => ({ member: await as(member.id), insider: await as(insider.id), guest: await as(guest.id), owner: await as(owner.id) });
    const s0 = await all();
    // La firma va como hash: ni el total ni la fecha de nada salen tal cual.
    expect(s0.member.sig).not.toMatch(/:/);
    expect(s0.member.rel).not.toMatch(/\//);

    // Un release y un issue en el team privado: solo lo notan quien está adentro y el owner.
    await createRelease(secret.id, owner.id, { name: 'Hidden' });
    await createIssue(secret.id, owner.id, { title: 'Hidden issue' }, { source: 'app' });
    const s1 = await all();
    expect(s1.member).toEqual(s0.member);
    expect(s1.guest).toEqual(s0.guest);
    expect(s1.insider.rel).not.toBe(s0.insider.rel);
    expect(s1.owner.sig).not.toBe(s0.owner.sig);

    // Un team abierto que el invitado no tiene: el miembro lo nota, el invitado no.
    await createRelease(other.id, owner.id, { name: 'Other 1' });
    const s2 = await all();
    expect(s2.guest).toEqual(s1.guest);
    expect(s2.member.rel).not.toBe(s1.member.rel);
    // Y el de su team, sí.
    await createRelease(open.id, owner.id, { name: 'Open 1' });
    expect((await as(guest.id)).rel).not.toBe(s2.guest.rel);
    // La del team trae su parte de releases aparte (la usan los selectores).
    expect((await projectLiveSignatures(open.id)).rel).toMatch(/^1\//);
    expect(await projectReleaseSignature(open.id)).toBe((await projectLiveSignatures(open.id)).rel);
  });

  it('los grupos y columnas de release son destino de arrastre ("Sin release" incluido)', () => {
    expect(groupDropTarget('release', 'r1')).toBe('release:r1');
    expect(groupDropTarget('release', '')).toBe('release:none');
  });
});
