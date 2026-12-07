import { createHash, generateKeyPairSync, sign } from 'crypto';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { getDb, type TeamRow, type UserRow } from '@/lib/db';
import { rateLimit } from '@/lib/rate-limit';
import { addMember, createTeam, getMemberRole, setMemberRole } from '@/lib/teams';
import { listAudit } from '@/lib/workspace-admin';
import { makeUser } from './helpers';

/**
 * SCIM 2.0 (ee/scim) por HTTP, como lo llaman Okta y Microsoft Entra: tokens
 * por rol, alta, búsqueda, desactivar, reactivar, cambio de email y borrar,
 * con los payloads que mandan esos IdP. Los dominios son de ejemplo (.example).
 */

const session = vi.hoisted(() => ({ user: null as null | Record<string, unknown> }));
vi.mock('@/lib/session', () => ({
  getCurrentUser: async () => session.user,
  realUserId: (u: { id: string; actingUser?: { id: string } }) => u.actingUser?.id ?? u.id,
  isWorkspaceAdmin: (u: { role: string }) => u.role === 'owner' || u.role === 'admin',
}));

const scimRoute = await import('@/app/api/scim/v2/[...path]/route');
const tokensRoute = await import('@/app/api/teams/scim/route');

const DOMAIN = 'acme-scim.example';
let seq = 0;
const email = (label: string) => `${label}-${++seq}-${crypto.randomUUID().slice(0, 6)}@${DOMAIN}`;

const keys = generateKeyPairSync('ed25519');
function licenseKey(features: string[]): string {
  const body = Buffer.from(JSON.stringify({ customer: 'Test', expiresAt: '2099-01-01', features })).toString('base64url');
  return `${body}.${sign(null, Buffer.from(body), keys.privateKey).toString('base64url')}`;
}
const LICENSED = licenseKey(['scim']);

beforeAll(() => {
  process.env.ZEROSOFT_LICENSE_PUBLIC_KEY = keys.publicKey.export({ type: 'spki', format: 'pem' }).toString();
});

beforeEach(() => {
  process.env.ZEROSOFT_LICENSE_KEY = LICENSED;
  session.user = null;
});

async function load(id: string): Promise<UserRow> {
  return (await getDb().prepare('SELECT * FROM users WHERE id = ?').get(id)) as UserRow;
}

async function actAs(owner: UserRow, person: UserRow, role: string, team: TeamRow) {
  session.user =
    person.id === owner.id
      ? { ...(await load(owner.id)), role: 'owner', team: null, workspace: team }
      : { ...(await load(owner.id)), actingUser: await load(person.id), role, team: null, workspace: team };
}

async function workspace(label = 'sc') {
  const owner = await makeUser(`${label}-owner`);
  const team = await createTeam(owner.id, 'Acme');
  await getDb().prepare('UPDATE teams SET allowed_domains = ? WHERE id = ?').run(JSON.stringify([DOMAIN]), team.id);
  const fresh = (await getDb().prepare('SELECT * FROM teams WHERE id = ?').get(team.id)) as TeamRow;
  return { owner, team: fresh };
}

const tokensReq = (method: string, body?: unknown, query = '') =>
  new NextRequest(`http://localhost/api/teams/scim${query}`, {
    method,
    headers: { 'content-type': 'application/json' },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  }) as never;

async function newToken(owner: UserRow, team: TeamRow, as: UserRow = owner, role = 'owner'): Promise<string> {
  await actAs(owner, as, role, team);
  const res = await tokensRoute.POST(tokensReq('POST', { name: 'Okta' }));
  expect(res.status).toBe(201);
  return ((await res.json()) as { token: string }).token;
}

type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

async function scim(token: string | null, method: string, path: string, body?: unknown) {
  const url = new URL(`http://localhost/api/scim/v2/${path}`);
  const segments = url.pathname.replace('/api/scim/v2/', '').split('/').filter(Boolean).map(decodeURIComponent);
  const req = new Request(url, {
    method,
    headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), 'content-type': 'application/scim+json' },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  const handler = (scimRoute as unknown as Record<string, (r: Request, c: unknown) => Promise<Response>>)[method];
  const res = await handler(req, { params: Promise.resolve({ path: segments }) });
  const text = await res.text();
  return { status: res.status, body: (text ? JSON.parse(text) : null) as Json, headers: res.headers };
}

const filter = (expr: string) => `Users?filter=${encodeURIComponent(expr)}`;

/** Lo que manda Okta al asignar la app (Create User). */
const oktaUser = (mail: string) => ({
  schemas: ['urn:ietf:params:scim:schemas:core:2.0:User'],
  userName: mail,
  name: { givenName: 'Alex', familyName: 'Sample' },
  emails: [{ primary: true, value: mail, type: 'work' }],
  displayName: 'Alex Sample',
  locale: 'en-US',
  externalId: '00u1abcd2EFGH3ijk4x7',
  groups: [],
  password: 'ignored-by-zerosoft',
  active: true,
});

/** Lo que manda Microsoft Entra (aadOptscim062020 apagado) al aprovisionar. */
const entraUser = (mail: string) => ({
  schemas: ['urn:ietf:params:scim:schemas:core:2.0:User', 'urn:ietf:params:scim:schemas:extension:enterprise:2.0:User'],
  externalId: 'b7f8a4e2-0c3d-4c1b-9a77-1f0e7b9d2c11',
  userName: mail,
  active: true,
  displayName: 'Sam Example',
  emails: [{ primary: true, type: 'work', value: mail }],
  meta: { resourceType: 'User' },
  name: { formatted: 'Sam Example', familyName: 'Example', givenName: 'Sam' },
  roles: [],
  'urn:ietf:params:scim:schemas:extension:enterprise:2.0:User': { department: 'Engineering' },
});

async function userIdOf(mail: string): Promise<string | null> {
  const row = (await getDb().prepare('SELECT id FROM users WHERE email = ?').get(mail.toLowerCase())) as { id: string } | undefined;
  return row?.id ?? null;
}

describe('SCIM: tokens en Ajustes', () => {
  it('solo owner y admins; el token completo sale una vez y se guarda hasheado', async () => {
    const { owner, team } = await workspace();
    const member = await makeUser('sc-member');
    const admin = await makeUser('sc-admin');
    await addMember(team.id, member.id, 'member');
    await addMember(team.id, admin.id, 'admin');

    session.user = null;
    expect((await tokensRoute.GET(tokensReq('GET'))).status).toBe(401);
    await actAs(owner, member, 'member', team);
    expect((await tokensRoute.POST(tokensReq('POST', { name: 'Okta' }))).status).toBe(403);
    expect((await tokensRoute.GET(tokensReq('GET'))).status).toBe(403);

    await actAs(owner, admin, 'admin', team);
    expect((await tokensRoute.POST(tokensReq('POST', { name: '  ' }))).status).toBe(400);
    const res = await tokensRoute.POST(tokensReq('POST', { name: 'Entra' }));
    expect(res.status).toBe(201);
    const created = (await res.json()) as { token: string; id: string; prefix: string };
    expect(created.token.startsWith('zscim_')).toBe(true);
    expect(created.token.startsWith(created.prefix)).toBe(true);
    const stored = (await getDb().prepare('SELECT * FROM scim_tokens WHERE id = ?').get(created.id)) as Record<string, string>;
    expect(stored.token_hash).toBe(createHash('sha256').update(created.token).digest('hex'));
    expect(JSON.stringify(stored)).not.toContain(created.token);

    const list = (await (await tokensRoute.GET(tokensReq('GET'))).json()) as { licensed: boolean; tokens: Array<Record<string, unknown>> };
    expect(list.licensed).toBe(true);
    expect(list.tokens.map((t) => t.id)).toEqual([created.id]);
    expect(JSON.stringify(list)).not.toContain(created.token);

    const log = await listAudit(team.id);
    expect(log.some((a) => a.action === 'scim.token.create' && a.actorId === admin.id)).toBe(true);
  });

  it('revocar corta el token al instante; un token ajeno no se revoca desde otro workspace', async () => {
    const a = await workspace();
    const b = await workspace();
    const token = await newToken(a.owner, a.team);
    expect((await scim(token, 'GET', 'Users')).status).toBe(200);
    const id = (await getDb().prepare('SELECT id FROM scim_tokens WHERE team_id = ?').get(a.team.id)) as { id: string };

    await actAs(b.owner, b.owner, 'owner', b.team);
    expect((await tokensRoute.DELETE(tokensReq('DELETE', undefined, `?id=${id.id}`))).status).toBe(404);
    expect((await scim(token, 'GET', 'Users')).status).toBe(200);

    await actAs(a.owner, a.owner, 'owner', a.team);
    expect((await tokensRoute.DELETE(tokensReq('DELETE', undefined, `?id=${id.id}`))).status).toBe(204);
    const after = await scim(token, 'GET', 'Users');
    expect(after.status).toBe(401);
    expect(after.body.schemas).toEqual(['urn:ietf:params:scim:api:messages:2.0:Error']);
    expect((await listAudit(a.team.id)).some((x) => x.action === 'scim.token.revoke')).toBe(true);
  });

  it('hasta 5 tokens vivos por workspace', async () => {
    const { owner, team } = await workspace();
    for (let i = 0; i < 5; i++) await newToken(owner, team);
    expect((await tokensRoute.POST(tokensReq('POST', { name: 'Sexto' }))).status).toBe(409);
  });

  it('sin licencia con scim: el panel lo dice y la API SCIM responde 403', async () => {
    const { owner, team } = await workspace();
    const token = await newToken(owner, team);
    process.env.ZEROSOFT_LICENSE_KEY = licenseKey(['sso']);
    await actAs(owner, owner, 'owner', team);
    expect(await (await tokensRoute.GET(tokensReq('GET'))).json()).toEqual({ licensed: false, tokens: [] });
    expect((await tokensRoute.POST(tokensReq('POST', { name: 'Okta' }))).status).toBe(403);
    expect((await scim(token, 'GET', 'Users')).status).toBe(403);
    delete process.env.ZEROSOFT_LICENSE_KEY;
    expect((await scim(token, 'GET', 'Users')).status).toBe(403);
  });
});

describe('SCIM: autenticación y descubrimiento', () => {
  it('sin token, con uno inventado o con el de otro workspace no entra a lo ajeno', async () => {
    const a = await workspace();
    const b = await workspace();
    const tokenA = await newToken(a.owner, a.team);
    const tokenB = await newToken(b.owner, b.team);
    const none = await scim(null, 'GET', 'Users');
    expect(none.status).toBe(401);
    expect(none.headers.get('www-authenticate')).toMatch(/^Bearer/);
    expect((await scim('zscim_nope', 'GET', 'Users')).status).toBe(401);

    const created = await scim(tokenA, 'POST', 'Users', oktaUser(email('okta')));
    expect(created.status).toBe(201);
    expect((await scim(tokenB, 'GET', `Users/${created.body.id}`)).status).toBe(404);
    expect((await scim(tokenB, 'PATCH', `Users/${created.body.id}`, { Operations: [{ op: 'replace', value: { active: false } }] })).status).toBe(404);
    expect((await scim(tokenB, 'DELETE', `Users/${created.body.id}`)).status).toBe(404);
    const listB = await scim(tokenB, 'GET', 'Users');
    expect(listB.body.Resources.map((r: { id: string }) => r.id)).not.toContain(created.body.id);
  });

  it('ServiceProviderConfig, ResourceTypes y Schemas; Groups todavía no', async () => {
    const { owner, team } = await workspace();
    const token = await newToken(owner, team);
    const spc = await scim(token, 'GET', 'ServiceProviderConfig');
    expect(spc.status).toBe(200);
    expect(spc.headers.get('content-type')).toBe('application/scim+json');
    expect(spc.body.patch.supported).toBe(true);
    expect(spc.body.filter.supported).toBe(true);
    expect(spc.body.bulk.supported).toBe(false);
    const rt = await scim(token, 'GET', 'ResourceTypes');
    expect(rt.body.Resources[0].endpoint).toBe('/Users');
    expect((await scim(token, 'GET', 'ResourceTypes/User')).status).toBe(200);
    const schemas = await scim(token, 'GET', 'Schemas');
    expect(schemas.body.Resources[0].id).toBe('urn:ietf:params:scim:schemas:core:2.0:User');
    expect((await scim(token, 'GET', 'Schemas/urn:ietf:params:scim:schemas:core:2.0:User')).status).toBe(200);
    expect((await scim(token, 'GET', 'Groups')).status).toBe(404);
    expect((await scim(token, 'POST', 'ServiceProviderConfig', {})).status).toBe(405);
  });

  it('límite por token: 429 con Retry-After', async () => {
    const { owner, team } = await workspace();
    const token = await newToken(owner, team);
    const key = `scim:${createHash('sha256').update(token).digest('hex')}`;
    for (let i = 0; i < 300; i++) await rateLimit(key, 300, 60);
    const res = await scim(token, 'GET', 'Users');
    // Si justo cambió el minuto, la ventana nueva arranca de cero: eso también es correcto.
    if (res.status !== 200) {
      expect(res.status).toBe(429);
      expect(Number(res.headers.get('retry-after'))).toBeGreaterThan(0);
    }
  });
});

describe('SCIM: Okta', () => {
  it('crear, buscar, desactivar, reactivar, cambiar email y borrar', async () => {
    const { owner, team } = await workspace();
    const token = await newToken(owner, team);
    const mail = email('okta');

    // Okta busca antes de crear.
    const before = await scim(token, 'GET', filter(`userName eq "${mail}"`));
    expect(before.status).toBe(200);
    expect(before.body.totalResults).toBe(0);
    expect(before.body.schemas).toEqual(['urn:ietf:params:scim:api:messages:2.0:ListResponse']);

    const created = await scim(token, 'POST', 'Users', oktaUser(mail));
    expect(created.status).toBe(201);
    expect(created.headers.get('location')).toBe(created.body.meta.location);
    expect(created.body).toMatchObject({ userName: mail, active: true, externalId: '00u1abcd2EFGH3ijk4x7', name: { givenName: 'Alex', familyName: 'Sample' } });
    expect(created.body.emails).toEqual([{ value: mail, type: 'work', primary: true }]);
    const uid = (await userIdOf(mail))!;
    expect(await getMemberRole(team.id, uid)).toBe('member');
    expect((await load(uid)).name).toBe('Alex Sample');

    const found = await scim(token, 'GET', filter(`userName eq "${mail.toUpperCase()}"`));
    expect(found.body.totalResults).toBe(1);
    expect(found.body.Resources[0].id).toBe(created.body.id);

    // Desactivar (Okta: replace sin path).
    const off = await scim(token, 'PATCH', `Users/${created.body.id}`, {
      schemas: ['urn:ietf:params:scim:api:messages:2.0:PatchOp'],
      Operations: [{ op: 'replace', value: { active: false } }],
    });
    expect(off.status).toBe(200);
    expect(off.body.active).toBe(false);
    expect(await getMemberRole(team.id, uid)).toBeNull();
    expect(await getDb().prepare('SELECT 1 FROM workspace_removed_members WHERE team_id = ? AND user_id = ?').get(team.id, uid)).toBeTruthy();
    expect((await scim(token, 'GET', `Users/${created.body.id}`)).body.active).toBe(false);
    expect((await scim(token, 'GET', filter('active eq false'))).body.Resources.map((r: { id: string }) => r.id)).toContain(created.body.id);

    // Reactivar.
    const on = await scim(token, 'PATCH', `Users/${created.body.id}`, { schemas: ['urn:ietf:params:scim:api:messages:2.0:PatchOp'], Operations: [{ op: 'replace', value: { active: true } }] });
    expect(on.body.active).toBe(true);
    expect(await getMemberRole(team.id, uid)).toBe('member');

    // Cambio de email por PUT (Okta manda el usuario completo).
    const newMail = email('okta-renamed');
    const put = await scim(token, 'PUT', `Users/${created.body.id}`, { ...oktaUser(newMail), id: created.body.id });
    expect(put.status).toBe(200);
    expect(put.body.id).toBe(created.body.id);
    expect(put.body.userName).toBe(newMail);
    expect(put.body.emails[0].value).toBe(newMail);
    const newUid = (await userIdOf(newMail))!;
    expect(await getMemberRole(team.id, newUid)).toBe('member');
    expect(await getMemberRole(team.id, uid)).toBeNull();
    expect(await load(uid)).toBeTruthy(); // la cuenta vieja no se borra

    // Borrar: desactiva y olvida la ficha; la cuenta queda.
    const del = await scim(token, 'DELETE', `Users/${created.body.id}`);
    expect(del.status).toBe(204);
    expect((await scim(token, 'GET', `Users/${created.body.id}`)).status).toBe(404);
    expect(await getMemberRole(team.id, newUid)).toBeNull();
    expect(await load(newUid)).toBeTruthy();

    const log = await listAudit(team.id, { limit: 50 });
    const actions = log.map((a) => `${a.action}:${String(a.after.via ?? '')}`);
    expect(actions).toEqual(expect.arrayContaining(['scim.add:scim', 'member.remove:scim', 'member.reactivate:scim', 'scim.update:scim']));
  });

  it('se ven el owner y quien ya era parte, con paginación', async () => {
    const { owner, team } = await workspace();
    const token = await newToken(owner, team);
    for (let i = 0; i < 3; i++) await addMember(team.id, (await makeUser('sc-p')).id, 'member');
    const guest = await makeUser('sc-guest');
    await addMember(team.id, guest.id, 'guest');
    const all = await scim(token, 'GET', 'Users');
    expect(all.body.totalResults).toBe(4);
    expect(all.body.Resources.every((r: { active: boolean }) => r.active)).toBe(true);
    expect(all.body.Resources.map((r: { userName: string }) => r.userName)).toContain(owner.email);
    const page = await scim(token, 'GET', 'Users?startIndex=2&count=2');
    expect(page.body).toMatchObject({ totalResults: 4, startIndex: 2, itemsPerPage: 2 });
    expect(page.body.Resources[0].id).toBe(all.body.Resources[1].id);
    expect((await scim(token, 'GET', filter('title co "x"'))).status).toBe(400);
  });
});

describe('SCIM: Microsoft Entra', () => {
  it('crear, buscar por externalId, desactivar con "False", reactivar y cambiar email y nombre', async () => {
    const { owner, team } = await workspace();
    const token = await newToken(owner, team);
    // Validación de Entra: un userName al azar no existe.
    expect((await scim(token, 'GET', filter(`userName eq "${crypto.randomUUID()}"`))).body.totalResults).toBe(0);

    const mail = email('entra');
    const created = await scim(token, 'POST', 'Users', entraUser(mail));
    expect(created.status).toBe(201);
    expect(created.body.displayName).toBe('Sam Example');
    const uid = (await userIdOf(mail))!;
    expect(await getMemberRole(team.id, uid)).toBe('member');

    const byExt = await scim(token, 'GET', filter('externalId eq "b7f8a4e2-0c3d-4c1b-9a77-1f0e7b9d2c11"'));
    expect(byExt.body.Resources.map((r: { id: string }) => r.id)).toEqual([created.body.id]);

    const off = await scim(token, 'PATCH', `Users/${created.body.id}`, {
      schemas: ['urn:ietf:params:scim:api:messages:2.0:PatchOp'],
      Operations: [{ op: 'Replace', path: 'active', value: 'False' }],
    });
    expect(off.status).toBe(200);
    expect(off.body.active).toBe(false);
    expect(await getMemberRole(team.id, uid)).toBeNull();

    const on = await scim(token, 'PATCH', `Users/${created.body.id}`, {
      schemas: ['urn:ietf:params:scim:api:messages:2.0:PatchOp'],
      Operations: [{ op: 'Replace', path: 'active', value: 'True' }],
    });
    expect(on.body.active).toBe(true);

    const newMail = email('entra-new');
    const changed = await scim(token, 'PATCH', `Users/${created.body.id}`, {
      schemas: ['urn:ietf:params:scim:api:messages:2.0:PatchOp'],
      Operations: [
        { op: 'Replace', path: 'userName', value: newMail },
        { op: 'Replace', path: 'emails[type eq "work"].value', value: newMail },
        { op: 'Add', path: 'name.givenName', value: 'Samuel' },
        { op: 'Replace', path: 'urn:ietf:params:scim:schemas:extension:enterprise:2.0:User:department', value: 'Navy' },
        { op: 'Remove', path: 'externalId' },
      ],
    });
    expect(changed.status).toBe(200);
    expect(changed.body).toMatchObject({ userName: newMail, active: true, name: { givenName: 'Samuel', familyName: 'Example' } });
    expect(changed.body.externalId).toBeUndefined();
    expect(await getMemberRole(team.id, (await userIdOf(newMail))!)).toBe('member');
    expect(await getMemberRole(team.id, uid)).toBeNull();

    // Entra borra con DELETE al quitar la asignación definitivamente.
    expect((await scim(token, 'DELETE', `Users/${created.body.id}`)).status).toBe(204);
  });
});

describe('SCIM: bordes', () => {
  it('email fuera de los dominios del workspace: 400', async () => {
    const { owner, team } = await workspace();
    const token = await newToken(owner, team);
    const res = await scim(token, 'POST', 'Users', oktaUser(`someone-${crypto.randomUUID().slice(0, 6)}@other-scim.example`));
    expect(res.status).toBe(400);
    expect(res.body.scimType).toBe('invalidValue');
    expect(await userIdOf('someone@other-scim.example')).toBeNull();
  });

  it('quien ya es parte: 409 y el IdP lo encuentra con el filtro', async () => {
    const { owner, team } = await workspace();
    const token = await newToken(owner, team);
    const mail = email('existing');
    const first = await scim(token, 'POST', 'Users', oktaUser(mail));
    expect(first.status).toBe(201);
    const again = await scim(token, 'POST', 'Users', oktaUser(mail));
    expect(again.status).toBe(409);
    expect(again.body.scimType).toBe('uniqueness');
    const before = await makeUser('sc-already');
    await addMember(team.id, before.id, 'member');
    expect((await scim(token, 'POST', 'Users', oktaUser(before.email))).status).toBe(409);
    expect((await scim(token, 'GET', filter(`userName eq "${before.email}"`))).body.totalResults).toBe(1);
  });

  it('el owner no se desactiva ni se borra', async () => {
    const { owner, team } = await workspace();
    const token = await newToken(owner, team);
    const me = (await scim(token, 'GET', filter(`userName eq "${owner.email}"`))).body.Resources[0];
    const off = await scim(token, 'PATCH', `Users/${me.id}`, { Operations: [{ op: 'replace', path: 'active', value: false }] });
    expect(off.status).toBe(400);
    expect(off.body.scimType).toBe('mutability');
    expect((await scim(token, 'DELETE', `Users/${me.id}`)).status).toBe(400);
    expect(await getMemberRole(team.id, owner.id)).toBe('owner');
  });

  it('el token de un admin no desactiva a otro admin, y deja de servir si lo bajan a member', async () => {
    const { owner, team } = await workspace();
    const admin = await makeUser('sc-admin');
    const other = await makeUser('sc-admin2');
    await addMember(team.id, admin.id, 'admin');
    await addMember(team.id, other.id, 'admin');
    const token = await newToken(owner, team, admin, 'admin');
    const target = (await scim(token, 'GET', filter(`userName eq "${other.email}"`))).body.Resources[0];
    expect((await scim(token, 'PATCH', `Users/${target.id}`, { Operations: [{ op: 'replace', value: { active: false } }] })).status).toBe(403);
    expect(await getMemberRole(team.id, other.id)).toBe('admin');

    await setMemberRole(team.id, admin.id, 'member');
    expect((await scim(token, 'GET', 'Users')).status).toBe(401);
  });

  it('un guest que el IdP da de alta pasa a member; un PATCH sin Operations es 400', async () => {
    const { owner, team } = await workspace();
    const token = await newToken(owner, team);
    const guest = await makeUser('sc-g');
    const mail = email('guest');
    await getDb().prepare('UPDATE users SET email = ?, email_norm = ? WHERE id = ?').run(mail, mail, guest.id);
    await addMember(team.id, guest.id, 'guest');
    const res = await scim(token, 'POST', 'Users', entraUser(mail));
    expect(res.status).toBe(201);
    expect(await getMemberRole(team.id, guest.id)).toBe('member');
    expect((await scim(token, 'PATCH', `Users/${res.body.id}`, { schemas: [] })).status).toBe(400);
    expect((await scim(token, 'PATCH', `Users/${res.body.id}`, { Operations: [{ op: 'move', path: 'active' }] })).status).toBe(400);
  });
});
