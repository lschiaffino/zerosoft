import { generateKeyPairSync, sign } from 'crypto';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { getDb, type TeamRow, type UserRow } from '@/lib/db';
import { addMember, createTeam } from '@/lib/teams';
import { createProject } from '@/lib/track-data';
import { makeUser } from './helpers';

/**
 * SCIM 2.0 Groups (ee/scim/groups): cada grupo es un team de Track. Protocolo
 * con los payloads reales de Okta (Push Groups) y Microsoft Entra, y por HTTP:
 * alta, vínculo con un team existente, miembros, renombrar, desvincular y
 * aislamiento entre workspaces. Los dominios son de ejemplo (.example).
 */

const session = vi.hoisted(() => ({ user: null as null | Record<string, unknown> }));
vi.mock('@/lib/session', () => ({
  getCurrentUser: async () => session.user,
  realUserId: (u: { id: string; actingUser?: { id: string } }) => u.actingUser?.id ?? u.id,
  isWorkspaceAdmin: (u: { role: string }) => u.role === 'owner' || u.role === 'admin',
}));

const scimRoute = await import('@/app/api/scim/v2/[...path]/route');
const tokensRoute = await import('@/app/api/teams/scim/route');

const DOMAIN = 'acme-scim-groups.example';
const PATCH_OP = 'urn:ietf:params:scim:api:messages:2.0:PatchOp';
const GROUP = 'urn:ietf:params:scim:schemas:core:2.0:Group';
let seq = 0;
const email = (label: string) => `${label}-${++seq}-${crypto.randomUUID().slice(0, 6)}@${DOMAIN}`;

const keys = generateKeyPairSync('ed25519');
function licenseKey(features: string[]): string {
  const body = Buffer.from(JSON.stringify({ customer: 'Test', expiresAt: '2099-01-01', features })).toString('base64url');
  return `${body}.${sign(null, Buffer.from(body), keys.privateKey).toString('base64url')}`;
}

beforeAll(() => {
  process.env.ZEROSOFT_LICENSE_PUBLIC_KEY = keys.publicKey.export({ type: 'spki', format: 'pem' }).toString();
});

beforeEach(() => {
  process.env.ZEROSOFT_LICENSE_KEY = licenseKey(['scim']);
  session.user = null;
});

type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

async function workspace(label = 'sg') {
  const owner = await makeUser(`${label}-owner`);
  const team = await createTeam(owner.id, 'Acme');
  await getDb().prepare('UPDATE teams SET allowed_domains = ? WHERE id = ?').run(JSON.stringify([DOMAIN]), team.id);
  const fresh = (await getDb().prepare('SELECT * FROM teams WHERE id = ?').get(team.id)) as TeamRow;
  const loaded = (await getDb().prepare('SELECT * FROM users WHERE id = ?').get(owner.id)) as UserRow;
  session.user = { ...loaded, role: 'owner', team: null, workspace: fresh };
  const res = await tokensRoute.POST(
    new NextRequest('http://localhost/api/teams/scim', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: 'IdP' }) }) as never,
  );
  expect(res.status).toBe(201);
  const token = ((await res.json()) as { token: string }).token;
  session.user = null;
  return { owner, team: fresh, token };
}

async function scim(token: string, method: string, path: string, body?: unknown) {
  const url = new URL(`http://localhost/api/scim/v2/${path}`);
  const segments = url.pathname.replace('/api/scim/v2/', '').split('/').filter(Boolean).map(decodeURIComponent);
  const req = new Request(url, {
    method,
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/scim+json' },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  const handler = (scimRoute as unknown as Record<string, (r: Request, c: unknown) => Promise<Response>>)[method];
  const res = await handler(req, { params: Promise.resolve({ path: segments }) });
  const text = await res.text();
  return { status: res.status, body: (text ? JSON.parse(text) : null) as Json, headers: res.headers };
}

/** Una persona dada de alta por el IdP: devuelve su id SCIM y su cuenta. */
async function provision(token: string, label: string): Promise<{ scimId: string; userId: string; mail: string }> {
  const mail = email(label);
  const res = await scim(token, 'POST', 'Users', { schemas: ['urn:ietf:params:scim:schemas:core:2.0:User'], userName: mail, active: true, emails: [{ value: mail, primary: true }] });
  expect(res.status).toBe(201);
  const row = (await getDb().prepare('SELECT id FROM users WHERE email = ?').get(mail)) as { id: string };
  return { scimId: res.body.id, userId: row.id, mail };
}

async function accessOf(projectId: string): Promise<string[]> {
  const rows = (await getDb().prepare('SELECT user_id FROM track_project_access WHERE project_id = ? ORDER BY user_id').all(projectId)) as Array<{ user_id: string }>;
  return rows.map((r) => r.user_id);
}

async function project(id: string): Promise<Record<string, unknown> | undefined> {
  return (await getDb().prepare('SELECT * FROM track_projects WHERE id = ?').get(id)) as Record<string, unknown> | undefined;
}

const groupsFilter = (expr: string, extra = '') => `Groups?filter=${encodeURIComponent(expr)}${extra}`;

describe('SCIM Groups: protocolo (PATCH, filtros, atributos)', () => {
  /** Un grupo con dos personas y un PATCH: devuelve el status, el scimType y los miembros (ids SCIM) que quedan. */
  async function patched(ops: unknown[]) {
    const { token } = await workspace();
    const a = await provision(token, 'pa');
    const b = await provision(token, 'pb');
    const c = await provision(token, 'pc');
    const g = await scim(token, 'POST', 'Groups', { schemas: [GROUP], displayName: 'Eng', members: [{ value: a.scimId }, { value: b.scimId }] });
    expect(g.status).toBe(201);
    const sub = (v: unknown): unknown => JSON.parse(JSON.stringify(v).replaceAll('$A', a.scimId).replaceAll('$B', b.scimId).replaceAll('$C', c.scimId));
    const res = await scim(token, 'PATCH', `Groups/${g.body.id}`, { schemas: [PATCH_OP], Operations: sub(ops) });
    const now = await scim(token, 'GET', `Groups/${g.body.id}`);
    const name = (id: string) => (id === a.scimId ? 'A' : id === b.scimId ? 'B' : id === c.scimId ? 'C' : id);
    return {
      status: res.status,
      scimType: res.body?.scimType as string | undefined,
      body: now.body,
      members: (now.body.members as Json[]).map((m) => name(m.value)).sort(),
    };
  }

  it('Okta: add con value array, remove con filtro en el path, replace sin path con id y displayName', async () => {
    expect((await patched([{ op: 'add', path: 'members', value: [{ value: '$C', display: 'c' }, { value: '$A' }] }])).members).toEqual(['A', 'B', 'C']);
    expect((await patched([{ op: 'remove', path: 'members[value eq "$B"]' }])).members).toEqual(['A']);
    const renamed = await patched([{ op: 'replace', value: { id: 'ignored', displayName: 'Platform' } }]);
    expect(renamed.body.displayName).toBe('Platform');
    expect(renamed.members).toEqual(['A', 'B']);
  });

  it('Entra: op en mayúsculas, Add y Remove con value array, Replace de displayName y externalId', async () => {
    const r = await patched([
      { op: 'Add', path: 'members', value: [{ $ref: null, value: '$C' }] },
      { op: 'Remove', path: 'members', value: [{ $ref: null, value: '$A' }] },
      { op: 'Replace', path: 'displayName', value: 'Eng updated' },
      { op: 'Replace', path: 'externalId', value: '8aa1a0c0-c4c3-4bc0-b4a5-2ef676900159' },
    ]);
    expect(r.status).toBe(200);
    expect(r.members).toEqual(['B', 'C']);
    expect(r.body).toMatchObject({ displayName: 'Eng updated', externalId: '8aa1a0c0-c4c3-4bc0-b4a5-2ef676900159' });
  });

  it('replace de members pisa la lista; remove sin value la vacía; paths con URN; add sin path', async () => {
    expect((await patched([{ op: 'replace', path: 'members', value: [{ value: '$C' }] }])).members).toEqual(['C']);
    expect((await patched([{ op: 'remove', path: 'members' }])).members).toEqual([]);
    expect((await patched([{ op: 'replace', path: `${GROUP}:displayName`, value: 'X' }])).body.displayName).toBe('X');
    expect((await patched([{ op: 'add', value: { members: [{ value: '$C' }] } }])).members).toEqual(['A', 'B', 'C']);
  });

  it('rechaza lo que no entiende con el scimType de RFC 7644 y sin tocar el team', async () => {
    const cases: Array<[unknown[], string]> = [
      [[], 'invalidSyntax'],
      [[{ op: 'move', path: 'members' }], 'invalidSyntax'],
      [[{ op: 'remove' }], 'noTarget'],
      [[{ op: 'replace', path: 'displayName', value: '  ' }], 'invalidValue'],
      [[{ op: 'remove', path: 'displayName' }], 'mutability'],
      [[{ op: 'add', path: 'owners', value: 'x' }], 'invalidPath'],
      [[{ op: 'Add', path: 'members', value: [{ value: '$C' }] }, { op: 'add', path: 'owners', value: 'x' }], 'invalidPath'],
    ];
    for (const [ops, type] of cases) {
      const r = await patched(ops);
      expect(r.status).toBe(400);
      expect(r.scimType).toBe(type);
      expect(r.members).toEqual(['A', 'B']);
      expect(r.body.displayName).toBe('Eng');
    }
  });

  it('filtros: displayName (sin distinguir mayúsculas, con comillas escapadas), externalId e id; otro atributo es invalidFilter', async () => {
    const { token } = await workspace();
    const g = await scim(token, 'POST', 'Groups', { schemas: [GROUP], displayName: 'Eng "core"', externalId: 'ext-1' });
    expect((await scim(token, 'GET', groupsFilter('displayName eq "eng \\"core\\""'))).body.Resources.map((r: Json) => r.id)).toEqual([g.body.id]);
    expect((await scim(token, 'GET', groupsFilter('externalId eq "ext-1"'))).body.totalResults).toBe(1);
    expect((await scim(token, 'GET', groupsFilter(`id eq "${g.body.id}"`))).body.totalResults).toBe(1);
    const bad = await scim(token, 'GET', groupsFilter('userName eq "x"'));
    expect(bad.status).toBe(400);
    expect(bad.body.scimType).toBe('invalidFilter');
    expect((await scim(token, 'GET', groupsFilter('displayName co "x"'))).body.scimType).toBe('invalidFilter');
    expect((await scim(token, 'GET', `Groups/${g.body.id}?attributes=displayName`)).body.members).toBeUndefined();
  });
});

describe('SCIM Groups: Okta Push Groups', () => {
  it('crea un team privado, suma, renombra, saca y desvincula sin borrar el team', async () => {
    const { team, token } = await workspace();
    const ana = await provision(token, 'ana');
    const bo = await provision(token, 'bo');

    const created = await scim(token, 'POST', 'Groups', { schemas: [GROUP], displayName: 'Okta Engineering', members: [] });
    expect(created.status).toBe(201);
    expect(created.headers.get('location')).toBe(created.body.meta.location);
    expect(created.body).toMatchObject({ schemas: [GROUP], displayName: 'Okta Engineering', members: [] });
    const p = await project(created.body.id);
    expect(p).toMatchObject({ team_id: team.id, name: 'Okta Engineering', visibility: 'private', status: 'active' });

    const add = await scim(token, 'PATCH', `Groups/${created.body.id}`, {
      schemas: [PATCH_OP],
      Operations: [{ op: 'add', path: 'members', value: [{ value: ana.scimId, display: ana.mail }, { value: bo.scimId, display: bo.mail }] }],
    });
    expect(add.status).toBe(200);
    expect(add.body.members.map((m: Json) => m.value).sort()).toEqual([ana.scimId, bo.scimId].sort());
    expect(await accessOf(created.body.id)).toEqual([ana.userId, bo.userId].sort());

    const renamed = await scim(token, 'PATCH', `Groups/${created.body.id}`, {
      schemas: [PATCH_OP],
      Operations: [{ op: 'replace', value: { id: created.body.id, displayName: 'Okta Platform' } }],
    });
    expect(renamed.body.displayName).toBe('Okta Platform');
    expect((await project(created.body.id))?.name).toBe('Okta Platform');

    const removed = await scim(token, 'PATCH', `Groups/${created.body.id}`, {
      schemas: [PATCH_OP],
      Operations: [{ op: 'remove', path: `members[value eq "${bo.scimId}"]` }],
    });
    expect(removed.body.members.map((m: Json) => m.value)).toEqual([ana.scimId]);
    expect(await accessOf(created.body.id)).toEqual([ana.userId]);

    // PUT (Okta con la API vieja): nombre y lista completa.
    const put = await scim(token, 'PUT', `Groups/${created.body.id}`, { schemas: [GROUP], id: created.body.id, displayName: 'Okta Platform', members: [{ value: bo.scimId }] });
    expect(put.status).toBe(200);
    expect(await accessOf(created.body.id)).toEqual([bo.userId]);

    const del = await scim(token, 'DELETE', `Groups/${created.body.id}`);
    expect(del.status).toBe(204);
    expect((await scim(token, 'GET', `Groups/${created.body.id}`)).status).toBe(404);
    expect((await scim(token, 'GET', 'Groups')).body.Resources.map((g: Json) => g.id)).not.toContain(created.body.id);
    // El team y su gente quedan.
    expect(await project(created.body.id)).toMatchObject({ name: 'Okta Platform', status: 'active' });
    expect(await accessOf(created.body.id)).toEqual([bo.userId]);

    const log = (await getDb().prepare("SELECT action, via FROM track_audit_log WHERE workspace_id = ? AND via = 'scim'").all(team.id)) as Array<{ action: string }>;
    expect(log.map((l) => l.action)).toEqual(expect.arrayContaining(['project.created', 'access.member_added', 'access.member_removed', 'project.updated']));
  });

  it('vincula un team existente con el mismo nombre (conserva visibilidad e issues); un segundo POST igual es 409', async () => {
    const { owner, team, token } = await workspace();
    const existing = await createProject(owner.id, team.id, { name: 'Design' });
    const ana = await provision(token, 'ana');
    const res = await scim(token, 'POST', 'Groups', { schemas: [GROUP], displayName: 'design', members: [{ value: ana.scimId }] });
    expect(res.status).toBe(201);
    expect(res.body.id).toBe(existing.id);
    expect(res.body.displayName).toBe('Design');
    expect((await project(existing.id))?.visibility).toBe('workspace');
    expect(await accessOf(existing.id)).toEqual([ana.userId]);
    const again = await scim(token, 'POST', 'Groups', { schemas: [GROUP], displayName: 'Design' });
    expect(again.status).toBe(409);
    expect(again.body.scimType).toBe('uniqueness');
  });
});

describe('SCIM Groups: Microsoft Entra', () => {
  it('busca por displayName sin members, crea con externalId y maneja Add, Remove y Replace', async () => {
    const { token } = await workspace();
    const sam = await provision(token, 'sam');
    const kai = await provision(token, 'kai');

    const none = await scim(token, 'GET', groupsFilter('displayName eq "Entra Sales"', '&excludedAttributes=members'));
    expect(none.status).toBe(200);
    expect(none.body.totalResults).toBe(0);

    const created = await scim(token, 'POST', 'Groups', {
      schemas: [GROUP, 'http://schemas.microsoft.com/2006/11/ResourceManagement/ADSCIM/Group'],
      externalId: '8aa1a0c0-c4c3-4bc0-b4a5-2ef676900159',
      displayName: 'Entra Sales',
      meta: { resourceType: 'Group' },
    });
    expect(created.status).toBe(201);
    expect(created.body.externalId).toBe('8aa1a0c0-c4c3-4bc0-b4a5-2ef676900159');

    const found = await scim(token, 'GET', groupsFilter('displayName eq "Entra Sales"', '&excludedAttributes=members'));
    expect(found.body.totalResults).toBe(1);
    expect(found.body.Resources[0].id).toBe(created.body.id);
    expect(found.body.Resources[0].members).toBeUndefined();
    expect((await scim(token, 'GET', groupsFilter('externalId eq "8aa1a0c0-c4c3-4bc0-b4a5-2ef676900159"'))).body.totalResults).toBe(1);

    const add = await scim(token, 'PATCH', `Groups/${created.body.id}`, {
      schemas: [PATCH_OP],
      Operations: [{ op: 'Add', path: 'members', value: [{ $ref: null, value: sam.scimId }, { $ref: null, value: kai.scimId }] }],
    });
    expect(add.status).toBe(200);
    expect(await accessOf(created.body.id)).toEqual([sam.userId, kai.userId].sort());

    await scim(token, 'PATCH', `Groups/${created.body.id}`, {
      schemas: [PATCH_OP],
      Operations: [
        { op: 'Remove', path: 'members', value: [{ $ref: null, value: sam.scimId }] },
        { op: 'Replace', path: 'displayName', value: 'Entra Sales EMEA' },
      ],
    });
    expect(await accessOf(created.body.id)).toEqual([kai.userId]);
    const got = await scim(token, 'GET', `Groups/${created.body.id}?excludedAttributes=members`);
    expect(got.body.displayName).toBe('Entra Sales EMEA');
    expect(got.body.members).toBeUndefined();
    expect((await scim(token, 'GET', `Groups/${created.body.id}`)).body.members).toEqual([
      expect.objectContaining({ value: kai.scimId, display: kai.mail, type: 'User' }),
    ]);
  });
});

describe('SCIM Groups: aislamiento y pertenencia', () => {
  it('otro workspace no ve ni toca el grupo, y sus Users no entran al team', async () => {
    const a = await workspace();
    const b = await workspace();
    const outsider = await provision(b.token, 'out');
    const group = await scim(a.token, 'POST', 'Groups', { schemas: [GROUP], displayName: 'A only' });
    expect(group.status).toBe(201);

    expect((await scim(b.token, 'GET', `Groups/${group.body.id}`)).status).toBe(404);
    expect((await scim(b.token, 'PATCH', `Groups/${group.body.id}`, { Operations: [{ op: 'add', path: 'members', value: [{ value: outsider.scimId }] }] })).status).toBe(404);
    expect((await scim(b.token, 'DELETE', `Groups/${group.body.id}`)).status).toBe(404);
    expect((await scim(b.token, 'GET', 'Groups')).body.Resources.map((g: Json) => g.id)).not.toContain(group.body.id);
    // Un team de A con el mismo nombre no se vincula desde B.
    const bGroup = await scim(b.token, 'POST', 'Groups', { schemas: [GROUP], displayName: 'A only' });
    expect(bGroup.status).toBe(201);
    expect(bGroup.body.id).not.toBe(group.body.id);

    // Un id de User de B mandado al grupo de A se ignora.
    const patched = await scim(a.token, 'PATCH', `Groups/${group.body.id}`, { Operations: [{ op: 'add', path: 'members', value: [{ value: outsider.scimId }] }] });
    expect(patched.status).toBe(200);
    expect(patched.body.members).toEqual([]);
    expect(await accessOf(group.body.id)).toEqual([]);
  });

  it('guests, personas desactivadas e ids inventados no entran', async () => {
    const { team, token } = await workspace();
    const guest = await makeUser('sg-guest');
    await addMember(team.id, guest.id, 'guest');
    const gone = await provision(token, 'gone');
    await scim(token, 'PATCH', `Users/${gone.scimId}`, { Operations: [{ op: 'replace', value: { active: false } }] });
    const guestScim = (await getDb().prepare('SELECT id FROM scim_users WHERE team_id = ? AND user_id = ?').get(team.id, guest.id)) as { id: string } | undefined;

    const res = await scim(token, 'POST', 'Groups', {
      schemas: [GROUP],
      displayName: 'Closed',
      members: [{ value: gone.scimId }, { value: 'made-up' }, ...(guestScim ? [{ value: guestScim.id }] : [])],
    });
    expect(res.status).toBe(201);
    expect(await accessOf(res.body.id)).toEqual([]);
  });

  it('descubrimiento: Group en ResourceTypes y Schemas', async () => {
    const { token } = await workspace();
    const rt = await scim(token, 'GET', 'ResourceTypes');
    expect(rt.body.Resources.map((r: Json) => r.endpoint)).toEqual(['/Users', '/Groups']);
    expect((await scim(token, 'GET', 'ResourceTypes/Group')).body.schema).toBe(GROUP);
    const schemas = await scim(token, 'GET', 'Schemas');
    expect(schemas.body.Resources.map((r: Json) => r.id)).toContain(GROUP);
    expect((await scim(token, 'GET', `Schemas/${GROUP}`)).status).toBe(200);
    expect((await scim(token, 'POST', 'Groups', { displayName: '' })).status).toBe(400);
  });
});
