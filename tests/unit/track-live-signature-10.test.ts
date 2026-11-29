/**
 * Track en vivo: la firma del issue abierto (POST /api/track/live) no delata
 * sub-issues ni relaciones de un team privado que quien mira no ve: no cambia
 * cuando cambian, y no se puede leer (es un hash). Miradas: miembro sin el
 * team privado y miembro con acceso. Datos inventados.
 */
import { describe, expect, it } from 'vitest';
import { createIssue, createProject } from '@/lib/track-data';
import { addProjectAccess, runAsTrackViewer, setProjectVisibility } from '@/lib/track-access';
import { issueSignature } from '@/lib/track-ux';
import { getDb } from '@/lib/db';
import { workspaceWithMember } from './access-helpers';

async function setup(label: string) {
  const w = await workspaceWithMember(label);
  const open = await createProject(w.owner.id, w.team.id, { name: 'Open' });
  const secret = await createProject(w.owner.id, w.team.id, { name: 'Private' });
  const issue = await createIssue(open.id, w.owner.id, { title: 'Visible', priority: 'low', description: [] });
  const hidden = await createIssue(secret.id, w.owner.id, { title: 'Hidden', priority: 'low', description: [] });
  await setProjectVisibility(secret.id, 'private', w.owner.id);
  await addProjectAccess(secret.id, w.friend.id, w.owner.id);
  return { w, issue, hidden };
}

const sigAs = (personId: string, issueId: string) => runAsTrackViewer(personId, () => issueSignature(issueId));
const touch = (id: string) => getDb().prepare("UPDATE track_issues SET updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '+1 second') WHERE id = ?").run(id);

describe('firma en vivo del issue: sin lo de teams que no se ven', () => {
  it('un sub-issue y una relación de un team privado no cambian la firma de quien no lo ve', async () => {
    const s = await setup('tls-sub');
    const member0 = await sigAs(s.w.member.id, s.issue.id);
    const friend0 = await sigAs(s.w.friend.id, s.issue.id);
    expect(member0).toMatch(/^[A-Za-z0-9_-]{22}$/);
    // El issue privado pasa a ser sub-issue del visible y además se relaciona con él.
    await getDb().prepare('UPDATE track_issues SET parent_id = ? WHERE id = ?').run(s.issue.id, s.hidden.id);
    await getDb().prepare("INSERT INTO track_issue_relations (id, issue_id, related_issue_id, type) VALUES (?, ?, ?, 'related')").run(crypto.randomUUID(), s.hidden.id, s.issue.id);
    expect(await sigAs(s.w.member.id, s.issue.id)).toBe(member0);
    const friend1 = await sigAs(s.w.friend.id, s.issue.id);
    expect(friend1).not.toBe(friend0);
    // Un cambio en el sub-issue privado: lo nota quien lo ve, no el resto.
    await touch(s.hidden.id);
    expect(await sigAs(s.w.member.id, s.issue.id)).toBe(member0);
    expect(await sigAs(s.w.friend.id, s.issue.id)).not.toBe(friend1);
  });

  it('una relación del issue visible hacia uno privado (la otra dirección) tampoco', async () => {
    const s = await setup('tls-out');
    const member0 = await sigAs(s.w.member.id, s.issue.id);
    const friend0 = await sigAs(s.w.friend.id, s.issue.id);
    await getDb().prepare("INSERT INTO track_issue_relations (id, issue_id, related_issue_id, type) VALUES (?, ?, ?, 'blocks')").run(crypto.randomUUID(), s.issue.id, s.hidden.id);
    expect(await sigAs(s.w.member.id, s.issue.id)).toBe(member0);
    expect(await sigAs(s.w.friend.id, s.issue.id)).not.toBe(friend0);
  });

  it('lo del issue mismo sí cambia la firma para todos; uno que no existe es "gone"', async () => {
    const s = await setup('tls-own');
    const before = await sigAs(s.w.member.id, s.issue.id);
    await touch(s.issue.id);
    expect(await sigAs(s.w.member.id, s.issue.id)).not.toBe(before);
    expect(await sigAs(s.w.member.id, 'nope')).toBe('gone');
  });
});
