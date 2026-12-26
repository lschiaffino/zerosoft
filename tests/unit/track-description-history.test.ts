import { describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { getDb } from '@/lib/db';
import { addMember, createTeam } from '@/lib/teams';
import { createIssue, createProject, deleteIssue, updateIssue } from '@/lib/track-data';
import { purgeDeletedIssue } from '@/lib/track-trash';
import { DESCRIPTION_VERSIONS_MAX, descriptionText, listDescriptionVersions, snapshotDescription } from '@/lib/track-description-history';
import { diffText } from '@/lib/docs-diff';
import { runsIntoPrevious } from '@/components/track/descriptionDiffGap';
import { makeUser } from './helpers';

/**
 * Historial de la descripción: cambiarla guarda el texto anterior, una sola vez por sesión de edición (misma
 * persona, 10 minutos), hasta 30 por issue. Lo lee quien puede ver el issue y nadie más; se borra con el issue.
 */

const session = vi.hoisted(() => ({ user: null as null | Record<string, unknown> }));
vi.mock('@/lib/session', () => ({
  getCurrentUser: async () => session.user,
  realUserId: (u: { id: string; actingUser?: { id: string } }) => u.actingUser?.id ?? u.id,
  isWorkspaceAdmin: (u: { role?: string }) => u.role === 'owner' || u.role === 'admin',
}));
vi.mock('next/server', async (orig) => ({
  ...(await orig<typeof import('next/server')>()),
  after: () => {},
}));
vi.mock('@/lib/events', () => ({ emitEvent: async () => {}, emitEventSoon: async () => {} }));

const route = await import('@/app/api/track/issues/description-history/route');
const get = async (issue: string) => {
  const res = await route.GET(new NextRequest(`http://x/api/track/issues/description-history?issue=${issue}`) as never);
  return { status: res.status, body: JSON.stringify(await res.json().catch(() => null)) };
};
const post = (body: unknown) =>
  route.POST(new NextRequest('http://x/api/track/issues/description-history', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }) as never);
const uid = () => crypto.randomUUID().slice(0, 6);
const blocks = (text: string) => [{ type: 'text', text }];
const count = async (issueId: string) =>
  Number(((await getDb().prepare('SELECT COUNT(*) AS c FROM track_issue_description_versions WHERE issue_id = ?').get(issueId)) as { c: number }).c);
const age = (issueId: string, minutes: number) =>
  getDb().prepare(`UPDATE track_issue_description_versions SET created_at = datetime('now', ?) WHERE issue_id = ?`).run(`-${minutes} minutes`, issueId);

async function setup() {
  const owner = await makeUser('tdh-own');
  const member = await makeUser('tdh-mem');
  const team = await createTeam(owner.id, 'History');
  await addMember(team.id, member.id);
  const project = await createProject(owner.id, team.id, { name: 'Web', slug: `tdh-${uid()}` });
  const issue = await createIssue(project.id, owner.id, { title: 'Spec', description: blocks('First draft') }, { source: 'app' });
  return { owner, member, team, project, issue };
}

describe('Track: historial de la descripción', () => {
  it('descriptionText lee bloques y texto suelto', () => {
    expect(descriptionText(JSON.stringify(blocks('Hello')))).toBe('Hello');
    expect(descriptionText('plain')).toBe('plain');
    expect(descriptionText('[]')).toBe('');
    expect(descriptionText(null)).toBe('');
  });

  it('el GET trae también la descripción de hoy, para marcar qué cambió, y leer no escribe versiones', async () => {
    const s = await setup();
    session.user = { ...s.owner, team: s.team, role: 'owner' };
    await updateIssue(s.issue.id, { description: blocks('First draft, with a plan') }, s.owner.id);
    const res = await route.GET(new NextRequest(`http://x/api/track/issues/description-history?issue=${s.issue.id}`) as never);
    const body = (await res.json()) as { rows: Array<{ text: string }>; current: string };
    expect(body.current).toBe('First draft, with a plan');
    expect(body.rows.map((r) => r.text)).toEqual(['First draft']);
    // De la versión a hoy: nada quitado salvo la palabra que cambió, lo agregado marcado.
    const diff = diffText(body.rows[0].text, body.current);
    expect(diff.filter((d) => d.op === 'del').map((d) => d.text)).toEqual(['draft']);
    expect(diff.filter((d) => d.op === 'ins').map((d) => d.text.trim())).toEqual(['draft, with a plan']);
    expect(diff.filter((d) => d.op !== 'ins').map((d) => d.text).join('')).toBe(body.rows[0].text);
    expect(diff.filter((d) => d.op !== 'del').map((d) => d.text).join('')).toBe(body.current);
    await route.GET(new NextRequest(`http://x/api/track/issues/description-history?issue=${s.issue.id}`) as never);
    expect(await count(s.issue.id)).toBe(1);
    // Quien no ve el issue no recibe ni las versiones ni el texto de hoy.
    const stranger = await makeUser('tdh-diff-str');
    session.user = { ...stranger, team: null, role: 'owner' };
    const denied = await get(s.issue.id);
    expect(denied.status).toBe(404);
    expect(denied.body).not.toContain('with a plan');
  });

  it('cambiar la descripción guarda el texto anterior una vez por sesión de edición', async () => {
    const s = await setup();
    session.user = { ...s.owner, team: s.team, role: 'owner' };
    await updateIssue(s.issue.id, { description: blocks('Second draft') }, s.owner.id);
    expect(await count(s.issue.id)).toBe(1);
    // Sigue escribiendo: los guardados siguientes de la misma persona no suman versiones.
    await updateIssue(s.issue.id, { description: blocks('Second draft, longer') }, s.owner.id);
    await updateIssue(s.issue.id, { description: blocks('Second draft, longer still') }, s.owner.id);
    expect(await count(s.issue.id)).toBe(1);
    // Otra persona pisa el texto: su versión anterior queda.
    await updateIssue(s.issue.id, { description: blocks('Rewritten') }, s.member.id);
    expect(await count(s.issue.id)).toBe(2);
    // Pasados los 10 minutos, una edición nueva de la primera persona vuelve a guardar.
    await age(s.issue.id, 11);
    await updateIssue(s.issue.id, { description: blocks('Third draft') }, s.owner.id);
    expect(await count(s.issue.id)).toBe(3);
    const versions = await listDescriptionVersions(s.issue.id);
    expect(versions[0].text).toBe('Rewritten');
    expect(versions.map((v) => v.text)).toContain('First draft');
    expect(versions[0].replacedByName).toBe(s.owner.name);
    // Cambiar otra cosa no guarda nada.
    await updateIssue(s.issue.id, { title: 'Spec v2' }, s.owner.id);
    expect(await count(s.issue.id)).toBe(3);
  });

  it('una descripción vacía no se guarda, y quedan las últimas 30', async () => {
    const s = await setup();
    expect(await snapshotDescription(s.issue.id, '[]', s.owner.id)).toBe(false);
    expect(await snapshotDescription(s.issue.id, JSON.stringify(blocks('   ')), s.owner.id)).toBe(false);
    for (let i = 0; i < DESCRIPTION_VERSIONS_MAX + 4; i++) {
      expect(await snapshotDescription(s.issue.id, JSON.stringify(blocks(`v${i}`)), `actor-${i}`)).toBe(true);
    }
    expect(await count(s.issue.id)).toBe(DESCRIPTION_VERSIONS_MAX);
    const versions = await listDescriptionVersions(s.issue.id);
    expect(versions[0].text).toBe(`v${DESCRIPTION_VERSIONS_MAX + 3}`);
    expect(versions.map((v) => v.text)).not.toContain('v0');
  });

  it('lo lee quien ve el issue: ni sin sesión, ni otro workspace, ni quien no entra a un team privado', async () => {
    const s = await setup();
    session.user = { ...s.owner, team: s.team, role: 'owner' };
    await updateIssue(s.issue.id, { description: blocks('Second draft') }, s.owner.id);

    session.user = null;
    expect((await get(s.issue.id)).status).toBe(401);

    session.user = { ...s.member, team: s.team, role: 'member' };
    const ok = await get(s.issue.id);
    expect(ok.status).toBe(200);
    expect(ok.body).toContain('First draft');

    const outsider = await makeUser('tdh-out');
    const other = await createTeam(outsider.id, 'Elsewhere');
    session.user = { ...outsider, team: other, role: 'owner' };
    const denied = await get(s.issue.id);
    expect(denied.status).toBe(404);
    expect(denied.body).not.toContain('First draft');

    // El team pasa a privado y el miembro no entra: deja de leer el historial.
    const db = getDb();
    await db.prepare("UPDATE track_projects SET visibility = 'private' WHERE id = ?").run(s.project.id);
    await db.prepare('INSERT OR IGNORE INTO track_project_access (project_id, user_id) VALUES (?, ?)').run(s.project.id, s.owner.id);
    session.user = { ...s.member, team: s.team, role: 'member' };
    const hidden = await get(s.issue.id);
    expect(hidden.status).toBe(404);
    expect(hidden.body).not.toContain('First draft');
  });

  it('restaurar pone la versión como descripción y guarda siempre el texto que había', async () => {
    const s = await setup();
    session.user = { ...s.owner, team: s.team, role: 'owner' };
    await updateIssue(s.issue.id, { description: blocks('Second draft') }, s.owner.id);
    const [first] = await listDescriptionVersions(s.issue.id);
    expect(first.text).toBe('First draft');

    // Dentro de la misma sesión de edición: igual se guarda "Second draft" antes de pisarlo, una sola vez.
    const res = await post({ issue: s.issue.id, version: first.id });
    expect(res.status).toBe(200);
    expect(await count(s.issue.id)).toBe(2);
    expect((await listDescriptionVersions(s.issue.id))[0].text).toBe('Second draft');
    const row = (await getDb().prepare('SELECT description FROM track_issues WHERE id = ?').get(s.issue.id)) as { description: string };
    expect(descriptionText(row.description)).toBe('First draft');

    // Una versión de otro issue no sirve, y otro workspace no restaura nada.
    const otherIssue = await createIssue(s.project.id, s.owner.id, { title: 'Other', description: blocks('Other text') }, { source: 'app' });
    expect((await post({ issue: otherIssue.id, version: first.id })).status).toBe(404);
    const outsider = await makeUser('tdh-out2');
    const other = await createTeam(outsider.id, 'Elsewhere');
    session.user = { ...outsider, team: other, role: 'owner' };
    expect((await post({ issue: s.issue.id, version: first.id })).status).toBe(404);
    session.user = null;
    expect((await post({ issue: s.issue.id, version: first.id })).status).toBe(401);
    expect(await count(s.issue.id)).toBe(2);
  });

  it('borrar el issue guarda su historial mientras está en la papelera; borrarlo del todo se lo lleva', async () => {
    const s = await setup();
    session.user = { ...s.owner, team: s.team, role: 'owner' };
    await updateIssue(s.issue.id, { description: blocks('Second draft') }, s.owner.id);
    expect(await count(s.issue.id)).toBe(1);
    await deleteIssue(s.issue.id);
    expect(await count(s.issue.id)).toBe(1);
    expect(await purgeDeletedIssue(s.issue.project_id, s.issue.id)).toBe(1);
    expect(await count(s.issue.id)).toBe(0);
  });

  it('una palabra quitada y su reemplazo pegados piden un aire; con espacio de por medio o al lado de texto igual, no', () => {
    const diff = diffText('First draft', 'Second draft');
    const changes = diff.filter((d) => d.op !== 'eq');
    expect(changes.map((d) => d.text)).toEqual(expect.arrayContaining(['First', 'Second']));
    const flags = diff.map((seg, i) => runsIntoPrevious(diff[i - 1], seg));
    expect(flags.filter(Boolean)).toHaveLength(1);
    expect(diff[flags.indexOf(true)].op).not.toBe('eq');
    expect(runsIntoPrevious(undefined, { op: 'del', text: 'a' })).toBe(false);
    expect(runsIntoPrevious({ op: 'eq', text: 'a' }, { op: 'ins', text: 'b' })).toBe(false);
    expect(runsIntoPrevious({ op: 'del', text: 'a' }, { op: 'eq', text: 'b' })).toBe(false);
    expect(runsIntoPrevious({ op: 'del', text: 'a ' }, { op: 'ins', text: 'b' })).toBe(false);
    expect(runsIntoPrevious({ op: 'del', text: 'a' }, { op: 'ins', text: ' b' })).toBe(false);
    expect(runsIntoPrevious({ op: 'del', text: 'a' }, { op: 'del', text: 'b' })).toBe(false);
    expect(runsIntoPrevious({ op: 'ins', text: 'a' }, { op: 'del', text: 'b' })).toBe(true);
    expect(runsIntoPrevious({ op: 'del', text: 'a' }, { op: 'ins', text: 'b' })).toBe(true);
  });
});
