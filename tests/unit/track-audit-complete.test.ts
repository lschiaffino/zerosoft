import { describe, expect, it } from 'vitest';
import { getDb } from '@/lib/db';
import { addMember, createTeam } from '@/lib/teams';
import {
  createIssue,
  createIssueComment,
  createIssueRelation,
  createProject,
  deleteIssueComment,
  deleteIssueRelation,
  updateIssueComment,
} from '@/lib/track-data';
import { AUDIT_ACTIONS, auditToCsv, listAudit, listAuditActors, recordAudit } from '@/lib/track-audit';
import { AUDIT_FILTER_ACTIONS, describeAuditData } from '@/lib/track-audit-describe';
import en from '@/messages/en/track.json';
import es from '@/messages/es/track.json';
import pt from '@/messages/pt/track.json';
import { makeUser } from './helpers';

async function setup() {
  const owner = await makeUser('aud-own');
  const member = await makeUser('aud-mem');
  const team = await createTeam(owner.id, 'Audit Co');
  await addMember(team.id, member.id);
  const project = await createProject(owner.id, team.id, { name: 'Core', slug: `core-${crypto.randomUUID().slice(0, 6)}` });
  const a = await createIssue(project.id, owner.id, { title: 'first' }, { source: 'app' });
  const b = await createIssue(project.id, owner.id, { title: 'second' }, { source: 'app' });
  return { owner, member, team, project, a, b };
}

/** Los eventos salen en after() (fuera de un request, al toque pero sin esperar): se espera la fila. */
async function waitFor(ws: string, action: string, pred: (r: Awaited<ReturnType<typeof listAudit>>['rows'][number]) => boolean) {
  for (let i = 0; i < 80; i++) {
    const row = (await listAudit(ws, { action })).rows.find(pred);
    if (row) return row;
    await new Promise((r) => setTimeout(r, 25));
  }
  return undefined;
}

describe('Track audit log: lo que antes no quedaba', () => {
  it('registra la edición y el borrado de un comentario, con sus respuestas', async () => {
    const s = await setup();
    const c = await createIssueComment(s.a.id, s.member.id, { body: 'hola' });
    await createIssueComment(s.a.id, s.owner.id, { body: 'respuesta', parentId: c.id });
    expect((await updateIssueComment(s.a.id, c.id, s.member.id, { body: 'hola editado' })).ok).toBe(true);
    const edited = await waitFor(s.team.id, 'comment.updated', (r) => r.entityId === c.id);
    expect(edited?.actorId).toBe(s.member.id);
    expect(edited?.entityLabel).toBe(`${s.a.identifier} first`);
    expect(edited?.projectId).toBe(s.project.id);

    expect((await deleteIssueComment(s.a.id, c.id, s.member.id)).ok).toBe(true);
    const deleted = await waitFor(s.team.id, 'comment.deleted', (r) => r.entityId === c.id);
    expect(deleted?.actorId).toBe(s.member.id);
    expect(deleted?.data).toEqual({ withReplies: 1 });
  });

  it('registra relaciones creadas y quitadas con el otro issue y el tipo', async () => {
    const s = await setup();
    const rels = await createIssueRelation(s.a.id, s.owner.id, s.b.id, 'blocks');
    const created = await waitFor(s.team.id, 'relation.created', (r) => r.entityId === s.a.id);
    expect(created?.data).toEqual({ relation: 'blocks', related: s.b.identifier });
    const relId = (rels as Array<{ id: string }>)[0].id;
    expect(await deleteIssueRelation(relId, s.b.id, s.member.id)).toBe(true);
    const removed = await waitFor(s.team.id, 'relation.deleted', (r) => r.entityId === s.a.id);
    expect(removed?.actorId).toBe(s.member.id);
    expect(removed?.data).toEqual({ relation: 'blocks', related: s.b.identifier });
  });

  it('muestra a quién afecta un cambio de acceso y filtra por persona y por días', async () => {
    const s = await setup();
    await recordAudit({ workspaceId: s.team.id, actorId: s.owner.id, action: 'access.role_changed', entityType: 'access', entityId: s.member.id, entityLabel: 'Core', projectId: s.project.id, data: { role: 'owner' }, ip: null });
    await recordAudit({ workspaceId: s.team.id, actorId: s.member.id, action: 'project.visibility', entityType: 'project', entityId: s.project.id, entityLabel: 'Core', projectId: s.project.id, data: { visibility: 'private' }, ip: null });
    // Una entrada vieja, para el filtro por días.
    await getDb()
      .prepare(`UPDATE track_audit_log SET created_at = '2020-01-15 10:00:00' WHERE workspace_id = ? AND action = 'project.visibility'`)
      .run(s.team.id);

    const role = (await listAudit(s.team.id, { action: 'access.role_changed' })).rows[0];
    expect(role.targetName).toBeTruthy();
    expect(auditToCsv([role]).split('\n')[1]).toContain(role.targetName!);

    const byMember = await listAudit(s.team.id, { actorId: s.member.id });
    expect(byMember.rows.every((r) => r.actorId === s.member.id)).toBe(true);
    expect(byMember.rows.some((r) => r.action === 'project.visibility')).toBe(true);

    const jan = await listAudit(s.team.id, { from: '2020-01-15', to: '2020-01-15' });
    expect(jan.rows.map((r) => r.action)).toEqual(['project.visibility']);
    expect((await listAudit(s.team.id, { from: '2020-01-16', to: '2020-01-31' })).total).toBe(0);
    // Un día mal escrito no filtra (ni rompe el SQL).
    expect((await listAudit(s.team.id, { from: "2020-01-01' OR 1=1 --" })).total).toBeGreaterThan(1);

    const actors = await listAuditActors(s.team.id);
    expect(actors.map((a) => a.id).sort()).toEqual([s.owner.id, s.member.id].sort());
  });
});

describe('Track audit log: detalle y textos', () => {
  const t = (key: string) => {
    const v = key.split('.').reduce<unknown>((o, k) => (o as Record<string, unknown> | undefined)?.[k], en);
    if (typeof v !== 'string') throw new Error(`missing ${key}`);
    return v;
  };

  it('describe la persona, el rol, la relación y el antes → después en palabras', () => {
    expect(describeAuditData({ action: 'access.role_changed', data: { role: 'owner' }, targetName: 'Ana' }, t)).toBe('Member: Ana · Role: Owner');
    expect(describeAuditData({ action: 'relation.created', data: { relation: 'blocks', related: 'ENG-2' } }, t)).toBe('Relation: blocks · Issue: ENG-2');
    expect(describeAuditData({ action: 'project.permissions', data: { settings: 'owners', labels: 'members' } }, t)).toBe('Settings: Owners · Labels: Members');
    expect(describeAuditData({ action: 'issue.updated', data: { priority: { from: 1, to: null } } }, t)).toBe('priority: 1 → ∅');
    expect(describeAuditData({ action: 'import.started', data: { source: 'linear' } }, t)).toBe('');
    expect(describeAuditData({ action: 'issue.created', data: { source: 'api', secretThing: 'x' } }, t)).toBe('Source: api');
    expect(describeAuditData({ action: 'issue.auto_purged', data: { count: 3 } }, t)).toBe('Issues: 3');
  });

  it('cada acción que escribe el servidor tiene filtro y texto en los tres idiomas', () => {
    expect([...AUDIT_FILTER_ACTIONS].sort()).toEqual([...AUDIT_ACTIONS].sort());
    for (const msgs of [en, es, pt]) {
      const actions = (msgs as { audit: { actions: Record<string, string> } }).audit.actions;
      for (const a of AUDIT_ACTIONS) expect(actions[a.replace('.', '_')], a).toBeTruthy();
    }
  });
});
