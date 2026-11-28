import { describe, expect, it } from 'vitest';
import { createTeam } from '@/lib/teams';
import { createProject } from '@/lib/track-data';
import { createRelease, deleteRelease, updateRelease } from '@/lib/track-releases';
import { projectSignature, workspaceSignature } from '@/lib/track-ux';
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

  it('los grupos y columnas de release son destino de arrastre ("Sin release" incluido)', () => {
    expect(groupDropTarget('release', 'r1')).toBe('release:r1');
    expect(groupDropTarget('release', '')).toBe('release:none');
  });
});
