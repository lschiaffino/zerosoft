import { generateKeyPairSync, sign } from 'crypto';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { getDb, type TeamRow, type UserRow } from '@/lib/db';
import { addMember, createTeam, getMemberRole } from '@/lib/teams';
import { deactivateMember, listAudit } from '@/lib/workspace-admin';
import { makeUser } from './helpers';
import { assertionXml, authnRequestOf, b64, idpMetadata, makeIdpKeys, responseXml, signResponse, type ResponseOpts, type TestIdpKeys } from './saml-fixtures';

/**
 * SAML 2.0 SSO (ee/saml) por HTTP, con un IdP de prueba (clave y certificado efímeros) que firma
 * como Okta y Entra: configuración por rol y sin licencia, login SP-initiated de punta a punta
 * (alta JIT como member, ticket, sesión), y los ataques: sin firma, firma inválida u otra clave,
 * SHA-1, signature wrapping, audiencia, destino y destinatario ajenos, vencida, replay, otro
 * navegador, no pedida, dominio ajeno o sin probar, desactivados, XXE y SSO exigido.
 */

const session = vi.hoisted(() => ({ user: null as null | Record<string, unknown> }));
vi.mock('@/lib/session', () => ({
  getCurrentUser: async () => session.user,
  realUserId: (u: { id: string; actingUser?: { id: string } }) => u.actingUser?.id ?? u.id,
  isWorkspaceAdmin: (u: { role: string }) => u.role === 'owner' || u.role === 'admin',
}));

const samlRoute = await import('@/app/api/sso/saml/[...path]/route');
const settingsRoute = await import('@/app/api/teams/saml/route');
const { authOptions } = await import('@/lib/auth');
const { ssoRequiredFor } = await import('@/ee/lib/license');

const IDP_ENTITY = 'http://www.okta.com/exk-test-idp';
const IDP_SSO = 'https://idp.example/app/sso/saml';
const BASE = 'http://localhost';

const licenseKeys = generateKeyPairSync('ed25519');
function licenseKey(features: string[]): string {
  const body = Buffer.from(JSON.stringify({ customer: 'Test', expiresAt: '2099-01-01', features })).toString('base64url');
  return `${body}.${sign(null, Buffer.from(body), licenseKeys.privateKey).toString('base64url')}`;
}
const LICENSED = licenseKey(['sso']);

let idp: TestIdpKeys;
let ipSeq = 0;

beforeAll(() => {
  process.env.ZEROSOFT_LICENSE_PUBLIC_KEY = licenseKeys.publicKey.export({ type: 'spki', format: 'pem' }).toString();
  process.env.SAML_DOMAIN_FAKE = '1';
  idp = makeIdpKeys();
});

beforeEach(() => {
  process.env.ZEROSOFT_LICENSE_KEY = LICENSED;
  session.user = null;
});

afterEach(() => {
  vi.useRealTimers();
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

let wsSeq = 0;
async function workspace() {
  const domain = `acme-saml-${++wsSeq}-${crypto.randomUUID().slice(0, 6)}.example`;
  const owner = await makeUser('saml-owner');
  const team = await createTeam(owner.id, 'Acme');
  await getDb().prepare('UPDATE teams SET allowed_domains = ? WHERE id = ?').run(JSON.stringify([domain]), team.id);
  const fresh = (await getDb().prepare('SELECT * FROM teams WHERE id = ?').get(team.id)) as TeamRow;
  return { owner, team: fresh, domain, acs: `${BASE}/api/sso/saml/acs/${fresh.id}`, entity: `${BASE}/api/sso/saml/metadata/${fresh.id}` };
}

const settingsReq = (method: string, body?: unknown) =>
  new NextRequest(`${BASE}/api/teams/saml`, {
    method,
    headers: { 'content-type': 'application/json' },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  }) as never;

type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

async function settings(method: string, body?: unknown): Promise<{ status: number; body: Json }> {
  const handler = (settingsRoute as unknown as Record<string, (r: NextRequest) => Promise<Response>>)[method];
  const res = await handler(settingsReq(method, body));
  return { status: res.status, body: (await res.json()) as Json };
}

/** Workspace con el dominio probado y el IdP de prueba conectado y prendido. */
async function connected(opts: { enforce?: boolean } = {}) {
  const ws = await workspace();
  await actAs(ws.owner, ws.owner, 'owner', ws.team);
  expect((await settings('POST', { domain: ws.domain })).status).toBe(200);
  const put = await settings('PUT', { metadataXml: idpMetadata(IDP_ENTITY, IDP_SSO, idp.certPem), enabled: true, enforce: opts.enforce ?? false });
  expect(put.status).toBe(200);
  session.user = null;
  return ws;
}

async function call(method: string, path: string, init: { body?: string; cookie?: string; contentType?: string } = {}) {
  const url = new URL(`${BASE}/api/sso/saml/${path}`);
  const segments = url.pathname.replace('/api/sso/saml/', '').split('/').filter(Boolean).map(decodeURIComponent);
  const req = new Request(url, {
    method,
    headers: {
      'x-forwarded-for': `10.9.${Math.floor(++ipSeq / 200)}.${ipSeq % 200}`,
      ...(init.cookie ? { cookie: init.cookie } : {}),
      ...(init.contentType ? { 'content-type': init.contentType } : {}),
    },
    ...(init.body !== undefined ? { body: init.body } : {}),
  });
  const handler = (samlRoute as unknown as Record<string, (r: Request, c: unknown) => Promise<Response>>)[method];
  return handler(req, { params: Promise.resolve({ path: segments }) });
}

function cookieValue(res: Response, name: string): string | null {
  for (const c of res.headers.getSetCookie()) {
    const [pair] = c.split(';');
    const [k, v] = pair.split('=');
    if (k.trim() === name) return v;
  }
  return null;
}

/** Empieza un login como lo hace el navegador: devuelve el id del AuthnRequest y la cookie del nonce. */
async function start(email: string) {
  const res = await call('GET', `login?email=${encodeURIComponent(email)}&locale=en`);
  expect(res.status).toBe(303);
  const location = res.headers.get('location') ?? '';
  expect(location.startsWith(IDP_SSO)).toBe(true);
  const nonce = cookieValue(res, 'zs_saml_nonce');
  expect(nonce).toBeTruthy();
  return { requestId: authnRequestOf(location).id, cookie: `zs_saml_nonce=${nonce}`, location };
}

async function post(teamId: string, samlResponse: string, cookie?: string) {
  const body = new URLSearchParams({ SAMLResponse: samlResponse, RelayState: '' }).toString();
  return call('POST', `acs/${teamId}`, { body, cookie, contentType: 'application/x-www-form-urlencoded' });
}

function opts(ws: Awaited<ReturnType<typeof workspace>>, requestId: string | null, email: string, extra: Partial<ResponseOpts> = {}): ResponseOpts {
  return { issuer: IDP_ENTITY, audience: ws.entity, acsUrl: ws.acs, inResponseTo: requestId, email, ...extra };
}

async function lastBlock(teamId: string): Promise<string | null> {
  const entry = (await listAudit(teamId, { limit: 20 })).find((a) => a.action === 'saml.blocked');
  return entry ? String(entry.after.reason) : null;
}

type Authorize = (c: unknown, r: unknown) => Promise<unknown>;
/** El authorize del CredentialsProvider 'saml' de lib/auth.ts (next-auth guarda el id y la función en `options`). */
function samlAuthorize(): Authorize {
  const provider = authOptions.providers.find((p) => (p as unknown as { options?: { id?: string } }).options?.id === 'saml' || p.id === 'saml') as unknown as {
    options?: { authorize?: Authorize };
    authorize?: Authorize;
  };
  return provider.options?.authorize ?? provider.authorize!;
}

async function redeem(res: Response): Promise<{ email: string; ssoTeamId: string } | null> {
  const ticket = cookieValue(res, 'zs_saml_ticket');
  if (!ticket) return null;
  return (await samlAuthorize()({}, { headers: { cookie: `zs_saml_ticket=${ticket}` } })) as { email: string; ssoTeamId: string } | null;
}

function expectRejected(res: Response, code = 'sso_failed') {
  expect(res.status).toBe(303);
  expect(res.headers.get('location')).toBe(`/en/auth/sso?error=${code}`);
  expect(cookieValue(res, 'zs_saml_ticket')).toBeNull();
}

describe('SAML: configuración en Ajustes', () => {
  it('solo owner y admins; sin licencia lo dice y las rutas responden 403', async () => {
    const ws = await workspace();
    const member = await makeUser('saml-member');
    const admin = await makeUser('saml-admin');
    await addMember(ws.team.id, member.id, 'member');
    await addMember(ws.team.id, admin.id, 'admin');

    expect((await settings('GET')).status).toBe(401);
    await actAs(ws.owner, member, 'member', ws.team);
    expect((await settings('GET')).status).toBe(403);
    expect((await settings('PUT', { enabled: true })).status).toBe(403);

    await actAs(ws.owner, admin, 'admin', ws.team);
    const got = await settings('GET');
    expect(got.status).toBe(200);
    expect(got.body.licensed).toBe(true);
    expect(got.body.sp.acsUrl).toBe(ws.acs);
    expect(got.body.sp.entityId).toBe(ws.entity);
    expect(got.body.domains).toEqual([expect.objectContaining({ domain: ws.domain, verified: false })]);

    process.env.ZEROSOFT_LICENSE_KEY = licenseKey(['scim']);
    expect((await settings('GET')).body).toEqual({ licensed: false });
    expect((await settings('PUT', { enabled: true })).status).toBe(403);
    expect((await call('GET', `login?team=${ws.team.id}`)).status).toBe(403);
    expect((await call('GET', `metadata/${ws.team.id}`)).status).toBe(403);
    expect((await post(ws.team.id, 'x')).status).toBe(403);
  });

  it('carga el IdP desde la metadata, exige dominio probado para prender, y lo registra', async () => {
    const ws = await workspace();
    await actAs(ws.owner, ws.owner, 'owner', ws.team);
    const md = idpMetadata(IDP_ENTITY, IDP_SSO, idp.certPem);
    // Sin dominio probado no se prende.
    expect((await settings('PUT', { metadataXml: md, enabled: true })).body.error).toBe('no_verified_domain');
    const saved = await settings('PUT', { metadataXml: md });
    expect(saved.status).toBe(200);
    expect(saved.body.connection).toMatchObject({ idpEntityId: IDP_ENTITY, idpSsoUrl: IDP_SSO, enabled: false, enforce: false });
    expect(saved.body.connection.certs).toHaveLength(1);
    expect((await settings('PUT', { enforce: true })).body.error).toBe('enforce_needs_enabled');

    expect((await settings('POST', { domain: 'otro.example' })).body.error).toBe('domain_not_in_workspace');
    expect((await settings('POST', { domain: ws.domain })).body.domains[0].verified).toBe(true);
    const on = await settings('PUT', { enabled: true, enforce: true });
    expect(on.body.connection).toMatchObject({ enabled: true, enforce: true });
    const team = (await getDb().prepare('SELECT sso_required_domains FROM teams WHERE id = ?').get(ws.team.id)) as { sso_required_domains: string };
    expect(JSON.parse(team.sso_required_domains)).toEqual([ws.domain]);

    const actions = (await listAudit(ws.team.id, { limit: 20 })).map((a) => a.action);
    expect(actions).toContain('saml.config');
    expect(actions).toContain('saml.domain.verify');

    // Metadata del SP descargable.
    const meta = await call('GET', `metadata/${ws.team.id}?download=1`);
    expect(meta.status).toBe(200);
    expect(meta.headers.get('content-disposition')).toContain('attachment');
    const xml = await meta.text();
    expect(xml).toContain(`entityID="${ws.entity}"`);
    expect(xml).toContain(`Location="${ws.acs}"`);

    // Borrar apaga el SSO exigido.
    expect((await settings('DELETE')).body.connection).toBeNull();
    const after = (await getDb().prepare('SELECT sso_required_domains FROM teams WHERE id = ?').get(ws.team.id)) as { sso_required_domains: string | null };
    expect(after.sso_required_domains).toBeNull();
  });

  it('rechaza certificados débiles, vencidos o ilegibles, URLs sin https y metadata con DOCTYPE', async () => {
    const ws = await workspace();
    await actAs(ws.owner, ws.owner, 'owner', ws.team);
    const weak = makeIdpKeys({ bits: 1024 });
    expect((await settings('PUT', { idpEntityId: IDP_ENTITY, idpSsoUrl: IDP_SSO, idpCert: weak.certPem })).body.error).toBe('weak_cert');
    expect((await settings('PUT', { idpEntityId: IDP_ENTITY, idpSsoUrl: IDP_SSO, idpCert: 'not a cert' })).body.error).toBe('invalid_cert');
    expect((await settings('PUT', { idpEntityId: IDP_ENTITY, idpSsoUrl: 'http://idp.example/sso', idpCert: idp.certPem })).body.error).toBe('invalid_sso_url');
    const xxe = `<?xml version="1.0"?><!DOCTYPE x [<!ENTITY e SYSTEM "file:///etc/passwd">]>${idpMetadata(IDP_ENTITY, IDP_SSO, idp.certPem).replace('<?xml version="1.0" encoding="UTF-8"?>', '')}`;
    expect((await settings('PUT', { metadataXml: xxe })).body.error).toBe('invalid_xml');
    // XML mal formado (etiquetas que no cierran): el parser corta y se responde invalid_xml, no un 500.
    const broken = idpMetadata(IDP_ENTITY, IDP_SSO, idp.certPem).replace(/<\/(\w+:)?EntityDescriptor>\s*$/, '</Nope>');
    expect((await settings('PUT', { metadataXml: broken })).body.error).toBe('invalid_xml');
    expect((await settings('PUT', { metadataUrl: 'http://idp.example/metadata' })).body.error).toBe('invalid_metadata_url');
    // A mano también vale.
    expect((await settings('PUT', { idpEntityId: IDP_ENTITY, idpSsoUrl: IDP_SSO, idpCert: idp.certPem })).status).toBe(200);
  });

  it('http solo para el IdP simulado en localhost, y solo con SAML_DOMAIN_FAKE fuera de Vercel', async () => {
    const ws = await workspace();
    await actAs(ws.owner, ws.owner, 'owner', ws.team);
    const put = async (idpSsoUrl: string) => (await settings('PUT', { idpEntityId: IDP_ENTITY, idpSsoUrl, idpCert: idp.certPem })).status;
    expect(await put('http://localhost:3210/api/e2e-idp/sso')).toBe(200);
    expect(await put('http://127.0.0.1/sso')).toBe(200);
    expect(await put('http://user:pw@localhost/sso')).toBe(400);
    expect((await settings('PUT', { metadataUrl: 'http://localhost/metadata' })).body.error).toBe('invalid_metadata_url');
    vi.stubEnv('VERCEL', '1');
    expect(await put('http://localhost/sso')).toBe(400);
    vi.unstubAllEnvs();
    vi.stubEnv('SAML_DOMAIN_FAKE', '');
    expect(await put('http://localhost/sso')).toBe(400);
    expect(await put(IDP_SSO)).toBe(200);
    vi.unstubAllEnvs();
  });

  it('un dominio probado es de un solo workspace', async () => {
    const a = await workspace();
    const b = await workspace();
    await getDb().prepare('UPDATE teams SET allowed_domains = ? WHERE id = ?').run(JSON.stringify([a.domain]), b.team.id);
    await actAs(a.owner, a.owner, 'owner', a.team);
    await settings('POST', { domain: a.domain });
    await actAs(b.owner, b.owner, 'owner', { ...b.team, allowed_domains: JSON.stringify([a.domain]) });
    const res = await settings('POST', { domain: a.domain });
    expect(res.body.domains[0].verified).toBe(true);
    await actAs(a.owner, a.owner, 'owner', a.team);
    const back = await settings('GET');
    expect(back.body.domains[0]).toMatchObject({ verified: false, elsewhere: true });
    expect((await listAudit(a.team.id, { limit: 10 })).map((x) => x.action)).toContain('saml.domain.lost');
  });
});

describe('SAML: login SP-initiated', () => {
  it('Okta: assertion firmada → alta JIT como member, ticket de un solo uso y sesión de ese workspace', async () => {
    const ws = await connected();
    const email = `ada@${ws.domain}`;
    const { requestId, cookie, location } = await start(email);
    expect(authnRequestOf(location).xml).toContain(`AssertionConsumerServiceURL="${ws.acs}"`);
    const res = await post(ws.team.id, b64(signResponse(responseXml(opts(ws, requestId, email)), idp)), cookie);
    expect(res.status).toBe(303);
    expect(res.headers.get('location')).toBe('/en/auth/sso/done');
    const ticket = cookieValue(res, 'zs_saml_ticket');
    expect(ticket).toBeTruthy();

    const user = (await getDb().prepare('SELECT * FROM users WHERE email = ?').get(email)) as UserRow;
    expect(await getMemberRole(ws.team.id, user.id)).toBe('member');
    const actions = (await listAudit(ws.team.id, { limit: 10 })).map((a) => a.action);
    expect(actions).toEqual(expect.arrayContaining(['saml.add', 'saml.login']));

    const authorize = samlAuthorize();
    const out = (await authorize({}, { headers: { cookie: `zs_saml_ticket=${ticket}` } })) as { email: string; ssoTeamId: string };
    expect(out).toMatchObject({ email, ssoTeamId: ws.team.id });
    // El ticket sirve una vez.
    expect(await authorize({}, { headers: { cookie: `zs_saml_ticket=${ticket}` } })).toBeNull();
  });

  it('Entra: Response firmada (sin firma en la assertion) y el email como claim', async () => {
    const ws = await connected();
    const email = `grace@${ws.domain}`;
    const { requestId, cookie } = await start(email);
    const xml = responseXml(
      opts(ws, requestId, email, {
        nameId: 'f3a9c2e1-upn-opaque',
        attributes: { 'http://schemas.xmlsoap.org/ws/2005/05/identity/claims/emailaddress': email, 'http://schemas.xmlsoap.org/ws/2005/05/identity/claims/givenname': 'Grace' },
      }),
    );
    const res = await post(ws.team.id, b64(signResponse(xml, idp, { what: 'response' })), cookie);
    expect(res.headers.get('location')).toBe('/en/auth/sso/done');
    expect((await redeem(res))?.email).toBe(email);
  });

  it('una persona ya admin sigue admin (nunca se cambia el rol) y el owner también entra', async () => {
    const ws = await connected();
    const admin = await makeUser('saml-adm');
    const email = `boss@${ws.domain}`;
    await getDb().prepare('UPDATE users SET email = ?, email_norm = ? WHERE id = ?').run(email, email, admin.id);
    await addMember(ws.team.id, admin.id, 'admin');
    const { requestId, cookie } = await start(email);
    const res = await post(ws.team.id, b64(signResponse(responseXml(opts(ws, requestId, email)), idp)), cookie);
    expect(res.headers.get('location')).toBe('/en/auth/sso/done');
    expect(await getMemberRole(ws.team.id, admin.id)).toBe('admin');
  });

  it('una respuesta no pedida (IdP-initiated) no entra: se vuelve a empezar desde el SP', async () => {
    const ws = await connected();
    const email = `tile@${ws.domain}`;
    const res = await post(ws.team.id, b64(signResponse(responseXml(opts(ws, null, email)), idp)));
    expect(res.status).toBe(303);
    expect(res.headers.get('location')).toBe(`/api/sso/saml/login?team=${encodeURIComponent(ws.team.id)}`);
    expect(cookieValue(res, 'zs_saml_ticket')).toBeNull();
    expect(await getDb().prepare('SELECT 1 FROM users WHERE email = ?').get(email)).toBeUndefined();
  });

  it('el link del ícono de la app (?team=) también empieza un login', async () => {
    const ws = await connected();
    const res = await call('GET', `login?team=${ws.team.id}`);
    expect(res.status).toBe(303);
    expect(res.headers.get('location')?.startsWith(IDP_SSO)).toBe(true);
    const off = await workspace();
    expect((await call('GET', `login?team=${off.team.id}`)).headers.get('location')).toBe('/en/auth/sso?error=sso_unavailable');
  });

  it('discover: solo los dominios probados con SSO prendido', async () => {
    const ws = await connected();
    const yes = await call('GET', `discover?email=${encodeURIComponent(`x@${ws.domain}`)}`);
    expect(((await yes.json()) as Json).url).toMatch(/^\/api\/sso\/saml\/login\?email=/);
    const no = await call('GET', `discover?email=${encodeURIComponent('x@nobody-saml.example')}`);
    expect(((await no.json()) as Json).sso).toBe(false);
  });
});

describe('SAML: ataques', () => {
  async function attempt(build: (ws: Awaited<ReturnType<typeof workspace>>, requestId: string, email: string) => string, opts2: { cookie?: (c: string) => string | undefined } = {}) {
    const ws = await connected();
    const email = `victim@${ws.domain}`;
    const { requestId, cookie } = await start(email);
    const res = await post(ws.team.id, build(ws, requestId, email), opts2.cookie ? opts2.cookie(cookie) : cookie);
    return { ws, res, email };
  }

  it('sin firma', async () => {
    const { ws, res } = await attempt((w, id, e) => b64(responseXml(opts(w, id, e))));
    expectRejected(res);
    expect(await lastBlock(ws.team.id)).toBe('unsigned');
  });

  it('firmada con otra clave', async () => {
    const other = makeIdpKeys();
    const { ws, res } = await attempt((w, id, e) => b64(signResponse(responseXml(opts(w, id, e)), other)));
    expectRejected(res);
    expect(await lastBlock(ws.team.id)).toBe('invalid_signature');
  });

  it('firma válida pero el email cambiado después', async () => {
    const { ws, res } = await attempt((w, id, e) => b64(signResponse(responseXml(opts(w, id, `nobody@${w.domain}`)), idp).replace(`nobody@${w.domain}`, e)));
    expectRejected(res);
    expect(await lastBlock(ws.team.id)).toBe('invalid_signature');
  });

  it('SHA-1', async () => {
    const { ws, res } = await attempt((w, id, e) => b64(signResponse(responseXml(opts(w, id, e)), idp, { sha1: true })));
    expectRejected(res);
    expect(await lastBlock(ws.team.id)).toBe('weak_signature_algorithm');
  });

  it('signature wrapping: assertion falsa y la firmada escondida', async () => {
    const { ws, res } = await attempt((w, id, e) => {
      // La firmada es de alguien del IdP; la falsa, sin firma, dice ser otra persona.
      const signed = signResponse(responseXml(opts(w, id, `mallory@${w.domain}`)), idp);
      const legit = /<saml:Assertion[\s\S]*<\/saml:Assertion>/.exec(signed)![0];
      const forged = assertionXml(opts(w, id, e)).replace('</saml:Issuer>', `</saml:Issuer><samlp:Extensions xmlns:samlp="urn:oasis:names:tc:SAML:2.0:protocol">${legit}</samlp:Extensions>`);
      return b64(signed.replace(legit, forged));
    });
    expectRejected(res);
    expect(await lastBlock(ws.team.id)).toBe('multiple_assertions');
    expect(await getDb().prepare('SELECT 1 FROM users WHERE email = ?').get(`victim@${ws.domain}`)).toBeUndefined();
  });

  it('signature wrapping: la Response firmada y una assertion sin firmar al lado', async () => {
    const { ws, res } = await attempt((w, id, e) => {
      const signed = signResponse(responseXml(opts(w, id, `mallory@${w.domain}`)), idp, { what: 'response' });
      return b64(signed.replace('</samlp:Response>', `${assertionXml(opts(w, id, e))}</samlp:Response>`));
    });
    expectRejected(res);
  });

  it('comentario en el NameID (truncado de email)', async () => {
    const { ws, res } = await attempt((w, id) => b64(signResponse(responseXml(opts(w, id, `victim@${w.domain}.evil.example`, { nameId: `victim@${w.domain}<!---->.evil.example` })), idp)));
    expectRejected(res, 'sso_domain');
    expect(await lastBlock(ws.team.id)).toBe('domain_not_allowed');
  });

  it('audiencia de otro SP', async () => {
    const { ws, res } = await attempt((w, id, e) => b64(signResponse(responseXml(opts(w, id, e, { audience: 'https://other-sp.example/saml' })), idp)));
    expectRejected(res);
    expect(await lastBlock(ws.team.id)).toBe('wrong_audience');
  });

  it('Destination y Recipient de otro ACS', async () => {
    const dest = await attempt((w, id, e) => b64(signResponse(responseXml(opts(w, id, e, { destination: 'https://other-sp.example/acs' })), idp)));
    expectRejected(dest.res);
    expect(await lastBlock(dest.ws.team.id)).toBe('wrong_destination');
    const rcpt = await attempt((w, id, e) => b64(signResponse(responseXml(opts(w, id, e, { recipient: 'https://other-sp.example/acs' })), idp)));
    expectRejected(rcpt.res);
    expect(await lastBlock(rcpt.ws.team.id)).toBe('wrong_recipient');
  });

  it('otro IdP (Issuer distinto) con la misma clave', async () => {
    const { ws, res } = await attempt((w, id, e) => b64(signResponse(responseXml(opts(w, id, e, { issuer: 'https://evil-idp.example' })), idp)));
    expectRejected(res);
    expect(await lastBlock(ws.team.id)).toBe('wrong_issuer');
  });

  it('vencida, y emitida hace más de 5 minutos', async () => {
    const t0 = Date.now();
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(t0);
    const ws = await connected();
    const email = `late@${ws.domain}`;
    const { requestId, cookie } = await start(email);
    const signed = b64(signResponse(responseXml(opts(ws, requestId, email, { validForMs: 2 * 60_000 })), idp));
    vi.setSystemTime(t0 + 4 * 60_000);
    expectRejected(await post(ws.team.id, signed, cookie));
    expect(await lastBlock(ws.team.id)).toBe('expired');

    const second = await start(email);
    const old = b64(signResponse(responseXml(opts(ws, second.requestId, email, { now: Date.now() - 10 * 60_000, validForMs: 60 * 60_000 })), idp));
    expectRejected(await post(ws.team.id, old, second.cookie));
    expect(await lastBlock(ws.team.id)).toBe('expired');
  });

  it('replay: la misma respuesta dos veces', async () => {
    const ws = await connected();
    const email = `twice@${ws.domain}`;
    const { requestId, cookie } = await start(email);
    const signed = b64(signResponse(responseXml(opts(ws, requestId, email)), idp));
    expect((await post(ws.team.id, signed, cookie)).headers.get('location')).toBe('/en/auth/sso/done');
    expectRejected(await post(ws.team.id, signed, cookie));
    expect(await lastBlock(ws.team.id)).toMatch(/^(invalid_in_response_to|unknown_request|replayed)$/);
  });

  it('replay de la assertion con otro pedido', async () => {
    const ws = await connected();
    const email = `again@${ws.domain}`;
    const first = await start(email);
    const assertionId = `_fixed${Date.now()}`;
    expect((await post(ws.team.id, b64(signResponse(responseXml(opts(ws, first.requestId, email, { assertionId })), idp)), first.cookie)).headers.get('location')).toBe(
      '/en/auth/sso/done',
    );
    const second = await start(email);
    // Misma assertion (mismo ID), ahora contestando el pedido nuevo.
    expectRejected(await post(ws.team.id, b64(signResponse(responseXml(opts(ws, second.requestId, email, { assertionId })), idp)), second.cookie));
    expect(await lastBlock(ws.team.id)).toBe('replayed');
  });

  it('login CSRF: la respuesta llega a otro navegador (sin la cookie del pedido)', async () => {
    const none = await attempt((w, id, e) => b64(signResponse(responseXml(opts(w, id, e)), idp)), { cookie: () => undefined });
    expectRejected(none.res);
    expect(await lastBlock(none.ws.team.id)).toBe('other_browser');
    const other = await attempt((w, id, e) => b64(signResponse(responseXml(opts(w, id, e)), idp)), { cookie: () => 'zs_saml_nonce=otro-navegador' });
    expectRejected(other.res);
  });

  it('pedido de otro workspace', async () => {
    const a = await connected();
    const b = await connected();
    const email = `x@${a.domain}`;
    const { requestId, cookie } = await start(email);
    // Lo firma el mismo IdP (dos workspaces con el mismo Okta), pero el pedido es de A.
    const res = await post(b.team.id, b64(signResponse(responseXml({ ...opts(b, requestId, email) }), idp)), cookie);
    expectRejected(res);
    // Lo que no contesta un pedido de este workspace no llena su registro.
    expect(await lastBlock(b.team.id)).toBeNull();
  });

  it('email de un dominio ajeno o sin probar', async () => {
    const { ws, res } = await attempt((w, id) => b64(signResponse(responseXml(opts(w, id, 'ceo@otra-empresa.example')), idp)));
    expectRejected(res, 'sso_domain');
    expect(await lastBlock(ws.team.id)).toBe('domain_not_allowed');
    expect(await getDb().prepare('SELECT 1 FROM users WHERE email = ?').get('ceo@otra-empresa.example')).toBeUndefined();
  });

  it('a quien desactivaron no lo devuelve el SSO', async () => {
    const ws = await connected();
    const person = await makeUser('saml-gone');
    const email = `gone@${ws.domain}`;
    await getDb().prepare('UPDATE users SET email = ?, email_norm = ? WHERE id = ?').run(email, email, person.id);
    await addMember(ws.team.id, person.id, 'member');
    await deactivateMember(ws.team, person.id, ws.owner.id);
    const { requestId, cookie } = await start(email);
    expectRejected(await post(ws.team.id, b64(signResponse(responseXml(opts(ws, requestId, email)), idp)), cookie), 'sso_deactivated');
    expect(await getMemberRole(ws.team.id, person.id)).toBeNull();
  });

  it('XXE y basura', async () => {
    const { ws, res } = await attempt((w, id, e) =>
      b64(`<?xml version="1.0"?><!DOCTYPE r [<!ENTITY x SYSTEM "file:///etc/passwd">]>${signResponse(responseXml(opts(w, id, e)), idp)}`),
    );
    expectRejected(res);
    expect(await lastBlock(ws.team.id)).toBe('xml_invalid_xml');
    const junk = await attempt(() => 'no es base64 %%%');
    expectRejected(junk.res);
  });

  it('sin licencia el ACS no valida nada', async () => {
    const ws = await connected();
    const email = `nolic@${ws.domain}`;
    const { requestId, cookie } = await start(email);
    process.env.ZEROSOFT_LICENSE_KEY = licenseKey(['scim']);
    const res = await post(ws.team.id, b64(signResponse(responseXml(opts(ws, requestId, email)), idp)), cookie);
    expect(res.status).toBe(403);
    expect(await getDb().prepare('SELECT 1 FROM users WHERE email = ?').get(email)).toBeUndefined();
  });
});

describe('SAML: SSO exigido', () => {
  it('Google o código: una persona del dominio no entra; el owner sí (acceso de emergencia)', async () => {
    const ws = await connected({ enforce: true });
    const person = await makeUser('saml-req');
    const email = `member@${ws.domain}`;
    await getDb().prepare('UPDATE users SET email = ?, email_norm = ? WHERE id = ?').run(email, email, person.id);
    await addMember(ws.team.id, person.id, 'member');
    const signIn = authOptions.callbacks!.signIn!;
    const blocked = await signIn({ user: { id: email, email }, account: { provider: 'email-code', type: 'credentials', providerAccountId: email } } as never);
    expect(blocked).toBe(`/en/auth/sso?error=sso_required&email=${encodeURIComponent(email)}`);
    expect(await lastBlock(ws.team.id)).toBe('sso_required');

    const ownerEmail = `owner@${ws.domain}`;
    await getDb().prepare('UPDATE users SET email = ?, email_norm = ? WHERE id = ?').run(ownerEmail, ownerEmail, ws.owner.id);
    expect(await signIn({ user: { id: ownerEmail, email: ownerEmail }, account: { provider: 'email-code', type: 'credentials', providerAccountId: ownerEmail } } as never)).toBe(true);

    // Sin licencia no se exige (no habría cómo entrar).
    process.env.ZEROSOFT_LICENSE_KEY = licenseKey(['scim']);
    expect(await signIn({ user: { id: email, email }, account: { provider: 'email-code', type: 'credentials', providerAccountId: email } } as never)).toBe(true);
  });

  it('una sesión que no entró por el SAML del workspace no abre el workspace', async () => {
    const ws = await connected({ enforce: true });
    const team = (await getDb().prepare('SELECT * FROM teams WHERE id = ?').get(ws.team.id)) as TeamRow;
    const person = { id: 'p1', email: `p@${ws.domain}` };
    expect(ssoRequiredFor(team, person, null)).toBe(true);
    expect(ssoRequiredFor(team, person, 'otro-workspace')).toBe(true);
    expect(ssoRequiredFor(team, person, ws.team.id)).toBe(false);
    expect(ssoRequiredFor(team, { id: ws.owner.id, email: `owner@${ws.domain}` }, null)).toBe(false);
    expect(ssoRequiredFor(team, { id: 'p2', email: 'guest@elsewhere.example' }, null)).toBe(false);
    // Si el dominio sale de Dominios, deja de exigirse.
    expect(ssoRequiredFor({ ...team, allowed_domains: '[]' }, person, null)).toBe(false);
  });
});
