import { describe, expect, it, vi } from 'vitest';
import { createApiKey } from '@/lib/api-auth';
import { addMember, createTeam } from '@/lib/teams';
import { createIssue, createProject, getIssue, listStatuses, updateIssue } from '@/lib/track-data';
import { setProjectVisibility } from '@/lib/track-access';
import { createRelease, extractIssueIdentifiers, getRelease } from '@/lib/track-releases';
import { makeUser } from './helpers';

vi.mock('next/server', async (orig) => ({
  ...(await orig<typeof import('next/server')>()),
  after: () => {},
}));
vi.mock('@/lib/events', () => ({ emitEvent: async () => {}, emitEventSoon: async () => {} }));

const syncRoute = await import('@/app/api/v1/track/releases/sync/route');
const listRoute = await import('@/app/api/v1/track/releases/route');

const uid = () => crypto.randomUUID().slice(0, 5);

function req(url: string, key: string, body?: unknown) {
  return new Request(`http://x${url}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

interface SyncBody {
  release: { id: string; name: string; version: string; status: string; teamKey: string };
  created: boolean;
  added: string[];
  alreadyIn: string[];
  notFound: string[];
  moved: string[];
  movedTo: string | null;
}

async function setup() {
  const owner = await makeUser('relci-own');
  const member = await makeUser('relci-mem');
  const team = await createTeam(owner.id, 'Acme');
  await addMember(team.id, member.id);
  const slug = `ci${uid()}`;
  const web = await createProject(owner.id, team.id, { name: 'Web', slug });
  const other = await createProject(owner.id, team.id, { name: 'Other', slug: `ot${uid()}` });
  const secret = await createProject(owner.id, team.id, { name: 'Secret', slug: `se${uid()}` });
  await setProjectVisibility(secret.id, 'private', owner.id);
  const { key } = await createApiKey(owner.id, 'ci', member.id, ['track:write']);
  const { key: readKey } = await createApiKey(owner.id, 'ro', member.id, ['track:read']);
  return { owner, member, team, web, other, secret, key, readKey, KEY: slug.toUpperCase() };
}

describe('Track: releases desde el CI', () => {
  it('saca los identificadores del team de commits y ramas, sin falsos positivos', () => {
    expect(
      extractIssueIdentifiers(['Fix total (WEB-12)', 'lauta/web-15-dark-mode', 'XWEB-3 no', 'WEB-120 y web-12 otra vez', 'API-4 de otro team', 'WEB-7a'], 'web'),
    ).toEqual(['WEB-12', 'WEB-15', 'WEB-120', 'WEB-7']);
    // Claves con guion (los slugs pueden tenerlos) se escapan y respetan.
    expect(extractIssueIdentifiers(['we-ab-3 listo', 'weXab-3'], 'we-ab')).toEqual(['WE-AB-3']);
    expect(extractIssueIdentifiers(['WEB-1'], '')).toEqual([]);
  });

  it('crea el release por versión, suma los issues de los commits, publica y pasa lo abierto al próximo', async () => {
    const s = await setup();
    const statuses = await listStatuses(s.web.id);
    const done = statuses.find((x) => x.category === 'done')!;
    const a = await createIssue(s.web.id, s.owner.id, { title: 'Checkout total' }, { source: 'app' });
    const b = await createIssue(s.web.id, s.owner.id, { title: 'Dark mode' }, { source: 'app' });
    const c = await createIssue(s.web.id, s.owner.id, { title: 'Named directly' }, { source: 'app' });
    const foreign = await createIssue(s.other.id, s.owner.id, { title: 'Other team' }, { source: 'app' });
    await updateIssue(a.id, { statusId: done.id }, s.owner.id);
    const next = await createRelease(s.web.id, s.owner.id, { name: 'Next', version: 'v2.5.0', status: 'planned' });

    const res = await syncRoute.POST(
      req('/api/v1/track/releases/sync', s.key, {
        teamId: s.KEY,
        version: 'v2.4.0',
        commits: [`Fix total (${a.identifier})`, `lauta/${b.identifier.toLowerCase()}-dark`, `${s.KEY}-99999 does not exist`],
        issues: [c.identifier, foreign.identifier],
      }),
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as SyncBody;
    expect(body.created).toBe(true);
    expect(body.release).toMatchObject({ name: 'v2.4.0', version: 'v2.4.0', status: 'in_progress', teamKey: s.KEY });
    expect(body.added.sort()).toEqual([a.identifier, b.identifier, c.identifier].sort());
    // El issue de otro team no entra (se informa como no encontrado en este team).
    expect(body.notFound).toEqual(expect.arrayContaining([foreign.identifier, `${s.KEY}-99999`]));
    expect((await getIssue(foreign.id))?.release_id ?? null).toBeNull();
    expect((await getIssue(a.id))?.release_id).toBe(body.release.id);

    // Correrlo de nuevo no suma nada ni crea otro release.
    const again = (await (
      await syncRoute.POST(req('/api/v1/track/releases/sync', s.key, { teamId: s.KEY, version: 'v2.4.0', commits: [a.identifier] }))
    ).json()) as SyncBody;
    expect(again.created).toBe(false);
    expect(again.release.id).toBe(body.release.id);
    expect(again.added).toEqual([]);
    expect(again.alreadyIn).toEqual([a.identifier]);

    // Publicar: lo terminado queda, lo abierto pasa al próximo release del team.
    const published = (await (
      await syncRoute.POST(req('/api/v1/track/releases/sync', s.key, { teamId: s.KEY, version: 'v2.4.0', status: 'released' }))
    ).json()) as SyncBody;
    expect(published.release.status).toBe('released');
    expect((await getRelease(body.release.id))?.released_at).toBeTruthy();
    expect(published.moved.sort()).toEqual([b.identifier, c.identifier].sort());
    expect(published.movedTo).toBe(next.id);
    expect((await getIssue(a.id))?.release_id).toBe(body.release.id);
    expect((await getIssue(b.id))?.release_id).toBe(next.id);

    // Un issue que ya salió en un release publicado no se mueve a otro.
    const later = (await (
      await syncRoute.POST(req('/api/v1/track/releases/sync', s.key, { teamId: s.KEY, version: 'v2.5.0', issues: [a.identifier] }))
    ).json()) as SyncBody;
    expect(later.release.id).toBe(next.id);
    expect(later.added).toEqual([]);
    expect(later.alreadyIn).toEqual([a.identifier]);
    expect((await getIssue(a.id))?.release_id).toBe(body.release.id);
  });

  it('sin versión usa el release abierto; sin abierto ni nombre responde 404; moveOpenIssues false deja todo', async () => {
    const s = await setup();
    const none = await syncRoute.POST(req('/api/v1/track/releases/sync', s.key, { teamId: s.KEY, commits: ['nothing'] }));
    expect(none.status).toBe(404);
    expect(((await none.json()) as { error: { code: string } }).error.code).toBe('no_open_release');

    const open = await createRelease(s.web.id, s.owner.id, { name: 'Sprint release', status: 'in_progress' });
    await createRelease(s.web.id, s.owner.id, { name: 'After', status: 'planned' });
    const issue = await createIssue(s.web.id, s.owner.id, { title: 'Pending' }, { source: 'app' });
    const res = (await (
      await syncRoute.POST(req('/api/v1/track/releases/sync', s.key, { teamId: s.KEY, issues: [issue.id], status: 'released', moveOpenIssues: false }))
    ).json()) as SyncBody;
    expect(res.release.id).toBe(open.id);
    expect(res.added).toEqual([issue.identifier]);
    expect(res.moved).toEqual([]);
    expect((await getIssue(issue.id))?.release_id).toBe(open.id);
  });

  it('acceso: team privado como 404, scope de lectura no escribe, la lista solo muestra lo que se ve', async () => {
    const s = await setup();
    await createRelease(s.secret.id, s.owner.id, { name: 'Hidden', version: 'h1' });
    const visible = await createRelease(s.web.id, s.owner.id, { name: 'Visible', version: 'v1' });

    expect((await syncRoute.POST(req('/api/v1/track/releases/sync', s.key, { teamId: s.secret.slug, version: 'x' }))).status).toBe(404);
    expect((await syncRoute.POST(req('/api/v1/track/releases/sync', s.readKey, { teamId: s.KEY, version: 'x' }))).status).toBe(403);
    expect((await syncRoute.POST(req('/api/v1/track/releases/sync', 'zs_nope', { teamId: s.KEY, version: 'x' }))).status).toBe(401);
    expect((await syncRoute.POST(req('/api/v1/track/releases/sync', s.key, { version: 'x' }))).status).toBe(400);

    const list = (await (await listRoute.GET(req('/api/v1/track/releases', s.readKey))).json()) as { data: Array<{ id: string; name: string }> };
    expect(list.data.map((r) => r.id)).toContain(visible.id);
    expect(list.data.map((r) => r.name)).not.toContain('Hidden');
    const filtered = (await (await listRoute.GET(req(`/api/v1/track/releases?teamId=${s.other.slug}`, s.readKey))).json()) as { data: unknown[] };
    expect(filtered.data).toEqual([]);
  });
});
