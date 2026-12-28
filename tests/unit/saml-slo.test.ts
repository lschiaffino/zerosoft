import { generateKeyPairSync, sign } from 'crypto';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { getDb, type TeamRow, type UserRow } from '@/lib/db';
import { createTeam } from '@/lib/teams';
import {
  authnRequestOf,
  b64,
  idpMetadata,
  logoutRequestXml,
  logoutResponseXml,
  makeIdpKeys,
  redirectMessage,
  redirectQuery,
  redirectSignatureValid,
  responseXml,
  signResponse,
  signRoot,
  type TestIdpKeys,
} from './saml-fixtures';
import { makeUser } from './helpers';

/**
 * Single logout SAML (ee/saml/logout) por HTTP, con el IdP de prueba firmando como Okta (Redirect)
 * y Entra (POST): cierre de sesión desde zerosoft que avisa al IdP con un LogoutRequest firmado,
 * LogoutRequest del IdP que cierra las sesiones de esa persona y contesta firmado, la URL de SLO
 * en Ajustes y en la metadata, y los ataques (sin firma, otra clave, SHA-1, replay, vencido, otro
 * destino, otro IdP, otro workspace).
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

const IDP_ENTITY = 'http://www.okta.com/exk-slo-idp';
const IDP_SSO = 'https://idp.example/app/sso/saml';
const IDP_SLO = 'https://idp.example/app/slo/saml';
const BASE = 'http://localhost';

const licenseKeys = generateKeyPairSync('ed25519');
function licenseKey(features: string[]): string {
  const body = Buffer.from(JSON.stringify({ customer: 'Test', expiresAt: '2099-01-01', features })).toString('base64url');
  return `${body}.${sign(null, Buffer.from(body), licenseKeys.privateKey).toString('base64url')}`;
}

let idp: TestIdpKeys;
let other: TestIdpKeys;
let ipSeq = 0;

beforeAll(() => {
  process.env.ZEROSOFT_LICENSE_PUBLIC_KEY = licenseKeys.publicKey.export({ type: 'spki', format: 'pem' }).toString();
  process.env.SAML_DOMAIN_FAKE = '1';
  idp = makeIdpKeys();
  other = makeIdpKeys({ cn: 'other-idp' });
});

beforeEach(() => {
  process.env.ZEROSOFT_LICENSE_KEY = licenseKey(['sso']);
  session.user = null;
});

type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

async function load(id: string): Promise<UserRow> {
  return (await getDb().prepare('SELECT * FROM users WHERE id = ?').get(id)) as UserRow;
}

let wsSeq = 0;
async function workspace() {
  const domain = `acme-slo-${++wsSeq}-${crypto.randomUUID().slice(0, 6)}.example`;
  const owner = await makeUser('slo-owner');
  const team = await createTeam(owner.id, 'Acme');
  await getDb().prepare('UPDATE teams SET allowed_domains = ? WHERE id = ?').run(JSON.stringify([domain]), team.id);
  const fresh = (await getDb().prepare('SELECT * FROM teams WHERE id = ?').get(team.id)) as TeamRow;
  const id = fresh.id;
  return {
    owner,
    team: fresh,
    domain,
    acs: `${BASE}/api/sso/saml/acs/${id}`,
    slo: `${BASE}/api/sso/saml/slo/${id}`,
    entity: `${BASE}/api/sso/saml/metadata/${id}`,
  };
}
type Ws = Awaited<ReturnType<typeof workspace>>;

async function settings(method: string, body?: unknown): Promise<{ status: number; body: Json }> {
  const handler = (settingsRoute as unknown as Record<string, (r: NextRequest) => Promise<Response>>)[method];
  const req = new NextRequest(`${BASE}/api/teams/saml`, {
    method,
    headers: { 'content-type': 'application/json' },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  const res = await handler(req as never);
  return { status: res.status, body: (await res.json()) as Json };
}

async function asOwner(ws: Ws) {
  session.user = { ...(await load(ws.owner.id)), role: 'owner', team: null, workspace: ws.team };
}

/** Workspace con dominio probado y el IdP de prueba conectado y prendido (con SLO, salvo que se pida sin). */
async function connected(opts: { slo?: boolean; keys?: TestIdpKeys } = {}) {
  const ws = await workspace();
  await asOwner(ws);
  expect((await settings('POST', { domain: ws.domain })).status).toBe(200);
  const md = idpMetadata(IDP_ENTITY, IDP_SSO, (opts.keys ?? idp).certPem, opts.slo === false ? undefined : IDP_SLO);
  const put = await settings('PUT', { metadataXml: md, enabled: true });
  expect(put.status).toBe(200);
  const sp = put.body.sp as { cert: unknown };
  expect(sp.cert).toBeTruthy();
  session.user = null;
  return ws;
}

async function call(method: string, path: string, init: { body?: string; cookie?: string; contentType?: string } = {}) {
  const url = new URL(`${BASE}/api/sso/saml/${path}`);
  const segments = url.pathname.replace('/api/sso/saml/', '').split('/').filter(Boolean).map(decodeURIComponent);
  const req = new Request(url, {
    method,
    headers: {
      'x-forwarded-for': `10.8.${Math.floor(++ipSeq / 200)}.${ipSeq % 200}`,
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

type Authorize = (c: unknown, r: unknown) => Promise<unknown>;
function samlAuthorize(): Authorize {
  const provider = authOptions.providers.find((p) => (p as unknown as { options?: { id?: string } }).options?.id === 'saml' || p.id === 'saml') as unknown as {
    options?: { authorize?: Authorize };
    authorize?: Authorize;
  };
  return provider.options?.authorize ?? provider.authorize!;
}

/** Login SAML completo (pedido, respuesta firmada, ticket, jwt de NextAuth): devuelve la persona y el id de su sesión. */
async function login(ws: Ws, local: string, sessionIndex = '_s1') {
  const email = `${local}@${ws.domain}`;
  const started = await call('GET', `login?email=${encodeURIComponent(email)}&locale=en`);
  const requestId = authnRequestOf(started.headers.get('location') ?? '').id;
  const nonce = cookieValue(started, 'zs_saml_nonce');
  const xml = responseXml({ issuer: IDP_ENTITY, audience: ws.entity, acsUrl: ws.acs, inResponseTo: requestId, email }).replace('SessionIndex="_s1"', `SessionIndex="${sessionIndex}"`);
  const acs = await call('POST', `acs/${ws.team.id}`, {
    body: new URLSearchParams({ SAMLResponse: b64(signResponse(xml, idp)) }).toString(),
    cookie: `zs_saml_nonce=${nonce}`,
    contentType: 'application/x-www-form-urlencoded',
  });
  expect(acs.headers.get('location')).toBe('/en/auth/sso/done');
  const user = await samlAuthorize()({}, { headers: { cookie: `zs_saml_ticket=${cookieValue(acs, 'zs_saml_ticket')}` } });
  expect(user).toBeTruthy();
  const jwt = authOptions.callbacks!.jwt! as unknown as (a: unknown) => Promise<{ sid: string; uid: string }>;
  const token = await jwt({ token: {}, user, account: { provider: 'saml', type: 'credentials', providerAccountId: email } });
  return { email, userId: token.uid, sid: token.sid };
}

async function sessionRow(sid: string): Promise<Json> {
  return (await getDb().prepare('SELECT * FROM user_sessions WHERE id = ?').get(sid)) as Json;
}

async function spCert(ws: Ws): Promise<string> {
  const res = await call('GET', `metadata/${ws.team.id}?cert=1`);
  expect(res.status).toBe(200);
  return res.text();
}

async function logoutAs(ws: Ws, who: { userId: string; sid: string }) {
  session.user = { ...(await load(who.userId)), sid: who.sid, role: 'member', team: null, workspace: ws.team };
  const res = await call('POST', 'logout?locale=es');
  session.user = null;
  return (await res.json()) as { url: string | null };
}

describe('SAML SLO: configuración y metadata', () => {
  it('la URL de SLO sale de la metadata del IdP, se cambia a mano, se saca vacía y solo https', async () => {
    const ws = await connected();
    await asOwner(ws);
    const got = await settings('GET');
    expect(got.body.connection.idpSloUrl).toBe(IDP_SLO);
    expect(got.body.sp.sloUrl).toBe(ws.slo);
    expect(got.body.sp.certUrl).toBe(`${ws.entity}?cert=1`);
    expect((await settings('PUT', { idpSloUrl: 'https://idp.example/other/slo' })).body.connection.idpSloUrl).toBe('https://idp.example/other/slo');
    const bad = await settings('PUT', { idpSloUrl: 'http://idp.example/slo' });
    expect(bad.status).toBe(400);
    expect(bad.body.error).toBe('invalid_slo_url');
    expect((await settings('PUT', { idpSloUrl: '' })).body.connection.idpSloUrl).toBeNull();
    // Otro cambio (prender/apagar) no lo toca.
    await settings('PUT', { idpSloUrl: IDP_SLO });
    expect((await settings('PUT', { enabled: true })).body.connection.idpSloUrl).toBe(IDP_SLO);
  });

  it('la metadata del SP declara el SLO (Redirect y POST) y el certificado de firma; el login sigue sin firmar', async () => {
    const ws = await connected();
    const res = await call('GET', `metadata/${ws.team.id}`);
    const xml = await res.text();
    expect(xml).toContain(`Binding="urn:oasis:names:tc:SAML:2.0:bindings:HTTP-Redirect" Location="${ws.slo}"`);
    expect(xml).toContain(`Binding="urn:oasis:names:tc:SAML:2.0:bindings:HTTP-POST" Location="${ws.slo}"`);
    expect(xml).toMatch(/KeyDescriptor use="signing"/);
    expect(xml).toMatch(/AuthnRequestsSigned="false"/);
    const pem = await spCert(ws);
    const body = pem.replace(/-----(BEGIN|END) CERTIFICATE-----/g, '').replace(/\s+/g, '');
    expect(xml).toContain(body);
    // El AuthnRequest no lleva firma.
    const started = await call('GET', `login?team=${ws.team.id}`);
    expect(new URL(started.headers.get('location') ?? '').searchParams.has('Signature')).toBe(false);
    // Un workspace sin panel abierto no tiene certificado todavía (la metadata pública no lo crea).
    const bare = await workspace();
    expect((await call('GET', `metadata/${bare.team.id}?cert=1`)).status).toBe(404);
  });
});

describe('SAML SLO: cerrar sesión desde zerosoft', () => {
  it('cierra la sesión y manda al IdP un LogoutRequest firmado con NameID y SessionIndex; el LogoutResponse vuelve a entrar', async () => {
    const ws = await connected();
    const ada = await login(ws, 'ada', '_okta-session-1');
    expect(await sessionRow(ada.sid)).toMatchObject({ sso_team_id: ws.team.id, sso_name_id: ada.email, sso_session_index: '_okta-session-1', revoked_at: null });

    const { url } = await logoutAs(ws, ada);
    expect(url?.startsWith(`${IDP_SLO}?`)).toBe(true);
    const msg = redirectMessage(url!);
    expect(msg.type).toBe('SAMLRequest');
    expect(msg.params.get('SigAlg')).toBe('http://www.w3.org/2001/04/xmldsig-more#rsa-sha256');
    expect(redirectSignatureValid(url!, await spCert(ws))).toBe(true);
    expect(redirectSignatureValid(url!, idp.certPem)).toBe(false);
    expect(msg.xml).toContain(`Destination="${IDP_SLO}"`);
    expect(msg.xml).toContain(`>${ws.entity}</saml:Issuer>`);
    expect(msg.xml).toContain(`>${ada.email}</saml:NameID>`);
    expect(msg.xml).toContain('>_okta-session-1</saml2p:SessionIndex>');
    expect((await sessionRow(ada.sid)).revoked_at).toBeTruthy();

    // El IdP contesta (Redirect, firmado): se vuelve a la pantalla de entrar en el idioma del pedido.
    const requestId = /\bID="([^"]+)"/.exec(msg.xml)![1];
    const reply = logoutResponseXml({ issuer: IDP_ENTITY, destination: ws.slo, inResponseTo: requestId });
    const back = await call('GET', `slo/${ws.team.id}?${redirectQuery('SAMLResponse', reply, idp)}`);
    expect(back.status).toBe(303);
    expect(back.headers.get('location')).toBe('/es/auth/signin');
    const row = (await getDb().prepare('SELECT kind, consumed_at_ms FROM saml_requests WHERE id = ?').get(requestId)) as Json;
    expect(row.kind).toBe('logout');
    expect(row.consumed_at_ms).toBeTruthy();
  });

  it('sin URL de SLO del IdP, o con una sesión que no entró por SAML, la salida es la de siempre', async () => {
    const ws = await connected({ slo: false });
    const ada = await login(ws, 'ada');
    expect((await logoutAs(ws, ada)).url).toBeNull();
    expect((await sessionRow(ada.sid)).revoked_at).toBeNull();

    const { createSession } = await import('@/lib/account-security');
    const sid = await createSession(ada.userId, { method: 'google', ip: null, userAgent: null });
    const withSlo = await connected();
    expect((await logoutAs(withSlo, { userId: ada.userId, sid })).url).toBeNull();
    session.user = null;
    expect((await (await call('POST', 'logout')).json()).url).toBeNull();
  });

  it('el id de un LogoutRequest no sirve como respuesta a un login', async () => {
    const ws = await connected();
    const ada = await login(ws, 'ada');
    const { url } = await logoutAs(ws, ada);
    const logoutId = /\bID="([^"]+)"/.exec(redirectMessage(url!).xml)![1];
    const xml = responseXml({ issuer: IDP_ENTITY, audience: ws.entity, acsUrl: ws.acs, inResponseTo: logoutId, email: ada.email });
    const res = await call('POST', `acs/${ws.team.id}`, {
      body: new URLSearchParams({ SAMLResponse: b64(signResponse(xml, idp)) }).toString(),
      contentType: 'application/x-www-form-urlencoded',
    });
    expect(res.headers.get('location')).toMatch(/^\/(en|es)\/auth\/sso\?error=sso_failed$/);
    expect(cookieValue(res, 'zs_saml_ticket')).toBeNull();
  });
});

describe('SAML SLO: el IdP cierra la sesión', () => {
  it('Okta (HTTP-Redirect firmado): cierra las sesiones de esa persona y contesta un LogoutResponse firmado', async () => {
    const ws = await connected();
    const a1 = await login(ws, 'ada', '_s-a');
    const a2 = await login(ws, 'ada', '_s-b');
    const bo = await login(ws, 'bo');
    const req = logoutRequestXml({ issuer: IDP_ENTITY, destination: ws.slo, nameId: a1.email, id: '_okta-logout-1' });
    const res = await call('GET', `slo/${ws.team.id}?${redirectQuery('SAMLRequest', req, idp, { relayState: 'okta-state' })}`);
    expect(res.status).toBe(303);
    const location = res.headers.get('location') ?? '';
    expect(location.startsWith(`${IDP_SLO}?`)).toBe(true);
    const msg = redirectMessage(location);
    expect(msg.type).toBe('SAMLResponse');
    expect(msg.xml).toContain('InResponseTo="_okta-logout-1"');
    expect(msg.xml).toContain('urn:oasis:names:tc:SAML:2.0:status:Success');
    expect(msg.params.get('RelayState')).toBe('okta-state');
    expect(redirectSignatureValid(location, await spCert(ws))).toBe(true);
    expect((await sessionRow(a1.sid)).revoked_at).toBeTruthy();
    expect((await sessionRow(a2.sid)).revoked_at).toBeTruthy();
    expect((await sessionRow(bo.sid)).revoked_at).toBeNull();
    const events = (await getDb().prepare("SELECT meta FROM security_events WHERE user_id = ? AND action = 'logout'").all(a1.userId)) as Array<{ meta: string }>;
    expect(events.some((e) => JSON.parse(e.meta).by === 'idp')).toBe(true);
  });

  it('Entra (HTTP-POST firmado) con SessionIndex: cierra solo esa sesión', async () => {
    const ws = await connected();
    const a1 = await login(ws, 'grace', '_entra-1');
    const a2 = await login(ws, 'grace', '_entra-2');
    const req = signRoot(logoutRequestXml({ issuer: IDP_ENTITY, destination: ws.slo, nameId: a1.email, sessionIndex: '_entra-1' }), idp, 'LogoutRequest');
    const res = await call('POST', `slo/${ws.team.id}`, { body: new URLSearchParams({ SAMLRequest: b64(req) }).toString(), contentType: 'application/x-www-form-urlencoded' });
    expect(res.status).toBe(303);
    expect((await sessionRow(a1.sid)).revoked_at).toBeTruthy();
    expect((await sessionRow(a2.sid)).revoked_at).toBeNull();
  });

  it('sin URL de SLO del IdP, igual cierra y responde 200', async () => {
    const ws = await connected({ slo: false });
    const ada = await login(ws, 'ada');
    const req = logoutRequestXml({ issuer: IDP_ENTITY, destination: ws.slo, nameId: ada.email });
    const res = await call('GET', `slo/${ws.team.id}?${redirectQuery('SAMLRequest', req, idp)}`);
    expect(res.status).toBe(200);
    expect((await sessionRow(ada.sid)).revoked_at).toBeTruthy();
  });

  it('solo cierra sesiones que entraron por el SAML de ese workspace', async () => {
    const a = await connected();
    const b = await connected();
    // Misma persona (mismo email) en dos workspaces con el mismo IdP.
    const inA = await login(a, 'shared');
    const email = inA.email;
    const { createSession } = await import('@/lib/account-security');
    const inB = await createSession(inA.userId, { method: 'saml', ssoTeamId: b.team.id, ssoSubject: { nameId: email, nameIdFormat: null, sessionIndex: '_s1' }, ip: null, userAgent: null });
    const google = await createSession(inA.userId, { method: 'google', ip: null, userAgent: null });
    const req = logoutRequestXml({ issuer: IDP_ENTITY, destination: a.slo, nameId: email });
    expect((await call('GET', `slo/${a.team.id}?${redirectQuery('SAMLRequest', req, idp)}`)).status).toBe(303);
    expect((await sessionRow(inA.sid)).revoked_at).toBeTruthy();
    expect((await sessionRow(inB)).revoked_at).toBeNull();
    expect((await sessionRow(google)).revoked_at).toBeNull();
  });
});

describe('SAML SLO: ataques', () => {
  async function victim() {
    const ws = await connected();
    const ada = await login(ws, 'ada');
    const req = (extra: Partial<Parameters<typeof logoutRequestXml>[0]> = {}) => logoutRequestXml({ issuer: IDP_ENTITY, destination: ws.slo, nameId: ada.email, ...extra });
    const stillIn = async () => (await sessionRow(ada.sid)).revoked_at === null;
    return { ws, ada, req, stillIn };
  }

  it('sin firma (Redirect y POST) no cierra nada', async () => {
    const v = await victim();
    expect((await call('GET', `slo/${v.ws.team.id}?${redirectQuery('SAMLRequest', v.req(), null)}`)).status).toBe(400);
    const post = await call('POST', `slo/${v.ws.team.id}`, { body: new URLSearchParams({ SAMLRequest: b64(v.req()) }).toString(), contentType: 'application/x-www-form-urlencoded' });
    expect(post.status).toBe(400);
    expect(await v.stillIn()).toBe(true);
  });

  it('firmado con otra clave, o con SHA-1', async () => {
    const v = await victim();
    expect((await call('GET', `slo/${v.ws.team.id}?${redirectQuery('SAMLRequest', v.req(), other)}`)).status).toBe(400);
    expect((await call('GET', `slo/${v.ws.team.id}?${redirectQuery('SAMLRequest', v.req(), idp, { sha1: true })}`)).status).toBe(400);
    const forged = signRoot(v.req(), other, 'LogoutRequest');
    expect((await call('POST', `slo/${v.ws.team.id}`, { body: new URLSearchParams({ SAMLRequest: b64(forged) }).toString(), contentType: 'application/x-www-form-urlencoded' })).status).toBe(400);
    expect(await v.stillIn()).toBe(true);
  });

  it('NameID cambiado después de firmar (POST)', async () => {
    const v = await victim();
    const signed = signRoot(v.req({ nameId: `someone@${v.ws.domain}` }), idp, 'LogoutRequest').replace(`someone@${v.ws.domain}`, v.ada.email);
    expect((await call('POST', `slo/${v.ws.team.id}`, { body: new URLSearchParams({ SAMLRequest: b64(signed) }).toString(), contentType: 'application/x-www-form-urlencoded' })).status).toBe(400);
    expect(await v.stillIn()).toBe(true);
  });

  it('otro Issuer, otro Destination, emitido hace más de 5 minutos', async () => {
    const v = await victim();
    const send = (xml: string) => call('GET', `slo/${v.ws.team.id}?${redirectQuery('SAMLRequest', xml, idp)}`);
    expect((await send(v.req({ issuer: 'http://www.okta.com/someone-else' }))).status).toBe(400);
    expect((await send(v.req({ destination: `${BASE}/api/sso/saml/slo/other-workspace` }))).status).toBe(400);
    expect((await send(v.req({ now: Date.now() - 7 * 60_000 }))).status).toBe(400);
    expect(await v.stillIn()).toBe(true);
  });

  it('replay: el mismo LogoutRequest dos veces no cierra la sesión nueva', async () => {
    const v = await victim();
    const query = redirectQuery('SAMLRequest', v.req({ id: '_replayed-1' }), idp);
    expect((await call('GET', `slo/${v.ws.team.id}?${query}`)).status).toBe(303);
    const again = await login(v.ws, 'ada');
    expect((await call('GET', `slo/${v.ws.team.id}?${query}`)).status).toBe(400);
    expect((await sessionRow(again.sid)).revoked_at).toBeNull();
  });

  it('un LogoutRequest firmado por el IdP de un workspace no vale en otro', async () => {
    // b tiene otro IdP (otra clave): lo firmado con la del IdP de a no cierra sus sesiones.
    const b = await connected({ keys: other });
    const person = await makeUser('slo-b');
    const email = `ada@${b.domain}`;
    const { createSession } = await import('@/lib/account-security');
    const sid = await createSession(person.id, { method: 'saml', ssoTeamId: b.team.id, ssoSubject: { nameId: email, nameIdFormat: null, sessionIndex: null }, ip: null, userAgent: null });
    const req = logoutRequestXml({ issuer: IDP_ENTITY, destination: b.slo, nameId: email });
    expect((await call('GET', `slo/${b.team.id}?${redirectQuery('SAMLRequest', req, idp)}`)).status).toBe(400);
    expect((await sessionRow(sid)).revoked_at).toBeNull();
    // Con la clave de su propio IdP, sí.
    expect((await call('GET', `slo/${b.team.id}?${redirectQuery('SAMLRequest', logoutRequestXml({ issuer: IDP_ENTITY, destination: b.slo, nameId: email }), other)}`)).status).toBe(303);
    expect((await sessionRow(sid)).revoked_at).toBeTruthy();
  });

  it('XML con DOCTYPE, otro mensaje, sin licencia', async () => {
    const v = await victim();
    const xxe = `<?xml version="1.0"?><!DOCTYPE x [<!ENTITY e SYSTEM "file:///etc/passwd">]>${v.req()}`;
    expect((await call('GET', `slo/${v.ws.team.id}?${redirectQuery('SAMLRequest', xxe, idp)}`)).status).toBe(400);
    const wrong = responseXml({ issuer: IDP_ENTITY, audience: v.ws.entity, acsUrl: v.ws.acs, inResponseTo: null, email: v.ada.email });
    expect((await call('GET', `slo/${v.ws.team.id}?${redirectQuery('SAMLRequest', wrong, idp)}`)).status).toBe(400);
    expect((await call('GET', `slo/${v.ws.team.id}`)).status).toBe(400);
    process.env.ZEROSOFT_LICENSE_KEY = licenseKey(['scim']);
    expect((await call('GET', `slo/${v.ws.team.id}?${redirectQuery('SAMLRequest', v.req(), idp)}`)).status).toBe(403);
    expect(await v.stillIn()).toBe(true);
  });
});
