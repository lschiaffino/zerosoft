import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import type { SessionUser } from '@/lib/session';
import { createConnection } from '@/lib/fleet/core';
import { crewActorOf } from '@/lib/crew/http';
import { createWorkspace, startWorkspace } from '@/lib/crew/workspaces';
import { setWorkspacePreview } from '@/lib/crew/runner';
import { cookieToken, enterToken, gateKey, resetPreviewAccessCache, signClaims, verifyClaims } from '@/lib/crew/preview-auth';
import { looksLikePreviewHost, previewHostConfig, previewHostMatch, previewOrigin, previewSameSite, previewSandbox } from '@/lib/crew/preview-host';
import {
  authCookieName,
  handlePreviewRequest,
  originalPath,
  previewLimited,
  rewriteLocation,
  rewriteSetCookie,
  upstreamCookie,
  upstreamHeaders,
} from '@/lib/crew/preview-proxy';
import { GATE_SCRIPT } from '@/lib/crew/preview-gate';
import { isPreviewPort, PREVIEW_GATE_PORT } from '@/lib/crew/types';
import { removeMember } from '@/lib/teams';
import { asMember, asOwner, workspaceWithMember } from './access-helpers';

const session = vi.hoisted(() => ({ user: null as SessionUser | null }));
vi.mock('@/lib/session', async (orig) => ({ ...((await orig()) as object), getCurrentUser: async () => session.user }));

const HOST = 'crew-preview.example.test';

beforeEach(() => {
  vi.stubEnv('FLEET_FAKE', '1');
  vi.stubEnv('CREW_RUNNER_FAKE', '1');
  vi.stubEnv('CREW_PREVIEW_HOST', HOST);
  vi.stubEnv('NEXTAUTH_SECRET', 'unit-test-secret-for-crew-preview');
  vi.stubEnv('NEXTAUTH_URL', 'https://app.example.org');
  resetPreviewAccessCache();
});
afterEach(() => {
  vi.unstubAllEnvs();
  session.user = null;
});

function proxied(path: string, init: { cookie?: string; host?: string; method?: string } = {}) {
  const headers = new Headers({ host: init.host ?? HOST });
  if (init.cookie) headers.set('cookie', init.cookie);
  return handlePreviewRequest(new Request(`https://${init.host ?? HOST}/api/crew/preview-proxy${path}`, { method: init.method ?? 'GET', headers }));
}

const cookieFor = (c: { w: string; ws: string; p: string }) =>
  `${authCookieName(true)}=${cookieToken({ ...c, s: '', e: 0, k: 'cookie' })}`;

describe('Crew: host de la vista previa', () => {
  it('lee CREW_PREVIEW_HOST (único o comodín) y reconoce solo ese host', () => {
    expect(previewHostConfig('')).toBeNull();
    expect(previewHostConfig('preview.example.app')).toBeNull();
    expect(previewHostConfig('crew-preview.example.app')).toEqual({ base: 'crew-preview.example.app', wildcard: false, protocol: 'https:' });
    expect(previewHostConfig('*.crew-preview.example.app')?.wildcard).toBe(true);
    expect(previewHostConfig('crew-preview.localhost:3101')?.protocol).toBe('http:');

    const one = previewHostConfig('crew-preview.example.app')!;
    expect(previewOrigin('abc', one)).toBe('https://crew-preview.example.app');
    expect(previewHostMatch('crew-preview.example.app', one)).toEqual({ workspaceId: '' });
    expect(previewHostMatch('other.example.app', one)).toBeNull();

    const many = previewHostConfig('*.crew-preview.example.app')!;
    expect(previewOrigin('3f1c-aa', many)).toBe('https://3f1c-aa.crew-preview.example.app');
    expect(previewOrigin('Bad_Id', many)).toBeNull();
    expect(previewHostMatch('3f1c-aa.crew-preview.example.app', many)).toEqual({ workspaceId: '3f1c-aa' });
    expect(previewHostMatch('crew-preview.example.app', many)).toBeNull();

    expect(looksLikePreviewHost('crew-preview.zerosoft-preview.app')).toBe(true);
    expect(looksLikePreviewHost('x.crew-preview.zerosoft-preview.app')).toBe(true);
    expect(looksLikePreviewHost('zerosoft.ai')).toBe(false);
  });

  it('origen opaco si el host de la vista previa es del mismo sitio que la app', () => {
    expect(previewSameSite('zerosoft.ai', previewHostConfig('crew-preview.zerosoft.ai'))).toBe(true);
    expect(previewSameSite('zerosoft.ai', previewHostConfig('crew-preview.zerosoft-preview.app'))).toBe(false);
    expect(previewSandbox(true)).not.toContain('allow-same-origin');
    expect(previewSandbox(false)).toContain('allow-same-origin');
  });

  it('el puerto del portero no se puede elegir', () => {
    expect(isPreviewPort(3000)).toBe(true);
    expect(isPreviewPort(PREVIEW_GATE_PORT)).toBe(false);
    expect(GATE_SCRIPT).toContain('timingSafeEqual');
    expect(GATE_SCRIPT).toContain("'x-zs-gate'");
  });
});

describe('Crew: pases y cookies de la vista previa', () => {
  it('firma, vencimiento y tipo', () => {
    const c = { w: 'w1', ws: 'ws1', p: 'p1', s: '' };
    const t = enterToken(c);
    expect(verifyClaims(t, 'enter')).toMatchObject(c);
    // Un pase no sirve como cookie, ni al revés.
    expect(verifyClaims(t, 'cookie')).toBeNull();
    // Cambiar un byte rompe la firma.
    const [body, sig] = t.split('.');
    const forged = Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(body, 'base64url').toString()), p: 'p2' })).toString('base64url');
    expect(verifyClaims(`${forged}.${sig}`, 'enter')).toBeNull();
    // Vencido.
    expect(verifyClaims(signClaims({ ...c, e: Math.floor(Date.now() / 1000) - 1, k: 'enter' }), 'enter')).toBeNull();
    // Con otra clave del servidor no vale.
    vi.stubEnv('NEXTAUTH_SECRET', 'another-secret-entirely');
    expect(verifyClaims(t, 'enter')).toBeNull();
  });

  it('sin NEXTAUTH_SECRET no hay vista previa', () => {
    vi.stubEnv('NEXTAUTH_SECRET', '');
    expect(() => gateKey('crew-ws-x')).toThrow('preview_not_configured');
    expect(verifyClaims('a.b', 'cookie')).toBeNull();
  });

  it('al dev server solo le llegan sus cookies, nunca las de zerosoft ni la de la vista previa', () => {
    const header = 'next-auth.session-token=SECRET; __Host-crewpv=PASS; zs_who=abc; zsp_sid=app1; zsp_theme=dark';
    expect(upstreamCookie(header)).toBe('sid=app1; theme=dark');
    const h = upstreamHeaders(
      new Headers({ cookie: header, host: HOST, 'x-forwarded-for': '1.2.3.4', 'x-zs-api-path': '/x', referer: 'https://a', 'x-zs-gate': 'evil', accept: 'text/html', rsc: '1' }),
      'KEY',
    );
    expect(h.get('cookie')).toBe('sid=app1; theme=dark');
    expect(h.get('x-zs-gate')).toBe('KEY');
    expect(h.get('x-forwarded-for')).toBeNull();
    expect(h.get('x-zs-api-path')).toBeNull();
    expect(h.get('referer')).toBeNull();
    expect(h.get('host')).toBeNull();
    expect(h.get('accept')).toBe('text/html');
    expect(h.get('rsc')).toBe('1');
  });

  it('las cookies del dev server quedan en este host: con prefijo, sin Domain', () => {
    expect(rewriteSetCookie('sid=1; Domain=.zerosoft.ai; Path=/; HttpOnly; SameSite=Lax')).toBe('zsp_sid=1; Path=/; HttpOnly; Secure; SameSite=None; Partitioned');
    expect(rewriteSetCookie('a=b; domain=example.app; max-age=60; Secure')).toBe('zsp_a=b; max-age=60; Secure; SameSite=None; Partitioned');
    expect(rewriteSetCookie('=nope')).toBeNull();
  });

  it('redirecciones a la VM o a localhost quedan en este host', () => {
    const up = 'https://sb-123.vercel.run';
    expect(rewriteLocation('https://sb-123.vercel.run/login?x=1', up)).toBe('/login?x=1');
    expect(rewriteLocation('http://localhost:5173/a', up)).toBe('/a');
    expect(rewriteLocation('/b', up)).toBe('/b');
    expect(rewriteLocation('https://github.com/login', up)).toBe('https://github.com/login');
  });

  it('el camino original sin el prefijo de la reescritura', () => {
    expect(originalPath('https://h/api/crew/preview-proxy')).toBe('/');
    expect(originalPath('https://h/api/crew/preview-proxy/@vite/client?t=1')).toBe('/@vite/client?t=1');
    expect(originalPath('https://h/src/main.tsx')).toBe('/src/main.tsx');
  });

  it('límite en memoria por clave y por minuto', () => {
    const t0 = 1_000_000;
    for (let i = 0; i < 3; i++) expect(previewLimited('k-test', 3, t0)).toBe(false);
    expect(previewLimited('k-test', 3, t0)).toBe(true);
    expect(previewLimited('k-test', 3, t0 + 61_000)).toBe(false);
  });
});

describe('Crew: acceso a la vista previa', () => {
  async function setup(label: string) {
    const w = await workspaceWithMember(label);
    const member = crewActorOf(asMember(w.owner, w.member));
    await createConnection(member, { kind: 'github', token: `fake-${label}`, repos: ['acme/web'] });
    const ws = await createWorkspace(member, { repo: 'acme/web' });
    await startWorkspace(ws.id);
    await setWorkspacePreview(`fake-ws-${ws.id}`, 5173);
    return { w, member, ws };
  }

  it('afuera 401, un compañero o alguien de otro workspace 403, la dueña ve el dev server', async () => {
    const { w, member, ws } = await setup('crew-pv-acc');
    // Sin cookie (cualquiera con la dirección): 401.
    const anon = await proxied('/');
    expect(anon.status).toBe(401);
    expect(anon.headers.get('content-security-policy')).toContain('sandbox');
    // Una cookie inventada: 401.
    expect((await proxied('/', { cookie: `${authCookieName(true)}=abc.def` })).status).toBe(401);
    // Alguien de otro workspace, con una cookie bien firmada a su nombre: 403.
    expect((await proxied('/', { cookie: cookieFor({ w: ws.id, ws: w.stranger.id, p: w.stranger.id }) })).status).toBe(403);
    // Un compañero del mismo workspace con el que no se compartió: 403.
    expect((await proxied('/', { cookie: cookieFor({ w: ws.id, ws: w.owner.id, p: w.friend.id }) })).status).toBe(403);
    // Ni el owner del workspace del equipo: el workspace de Crew es de quien lo creó.
    expect((await proxied('/', { cookie: cookieFor({ w: ws.id, ws: w.owner.id, p: w.owner.id }) })).status).toBe(403);

    const mine = cookieFor({ w: ws.id, ws: member.ws, p: member.person });
    const ok = await proxied('/', { cookie: mine });
    expect(ok.status).toBe(200);
    expect(await ok.text()).toContain('Preview on port 5173');
    expect(ok.headers.get('cache-control')).toBe('private, no-store');
    expect(ok.headers.get('content-security-policy')).toMatch(/^sandbox allow-scripts .*; frame-ancestors https:\/\/app\.example\.org$/);
    // En otro host (zerosoft.ai), la ruta del proxy no existe.
    expect((await proxied('/', { cookie: mine, host: 'app.example.org' })).status).toBe(404);

    // Si la sacan del equipo, deja de verla.
    await removeMember(w.team.id, w.member.id);
    resetPreviewAccessCache();
    expect((await proxied('/', { cookie: mine })).status).toBe(403);
  });

  it('el pase de entrada: solo de la dueña, una vez, y deja una cookie httpOnly de este host', async () => {
    const { w, member, ws } = await setup('crew-pv-enter');
    const teammate = enterToken({ w: ws.id, ws: w.owner.id, p: w.friend.id, s: '' });
    expect((await proxied(`/__zs_preview/enter?t=${encodeURIComponent(teammate)}`)).status).toBe(403);
    expect((await proxied('/__zs_preview/enter?t=nope')).status).toBe(401);

    const t = enterToken({ w: ws.id, ws: member.ws, p: member.person, s: '' });
    const res = await proxied(`/__zs_preview/enter?t=${encodeURIComponent(t)}`);
    expect(res.status).toBe(303);
    expect(res.headers.get('location')).toBe('/');
    const set = res.headers.get('set-cookie') ?? '';
    expect(set).toMatch(/^__Host-crewpv=/);
    expect(set).toContain('HttpOnly');
    expect(set).toContain('Secure');
    expect(set).toContain('SameSite=None');
    expect(set).not.toMatch(/domain=/i);
    // El mismo pase no entra dos veces.
    expect((await proxied(`/__zs_preview/enter?t=${encodeURIComponent(t)}`)).status).toBe(401);
    // La cookie que dejó abre la vista previa.
    const cookie = set.split(';')[0];
    expect((await proxied('/', { cookie })).status).toBe(200);
  });

  it('la API del workspace: sin sesión 401, otro workspace o un compañero 403, la dueña recibe un pase al host privado', async () => {
    const { w, ws } = await setup('crew-pv-api');
    const route = await import('@/lib/routes/crew/workspaces/[id]/preview/route');
    const get = () => route.GET(new NextRequest(`http://localhost/api/crew/workspaces/${ws.id}/preview`), { params: Promise.resolve({ id: ws.id }) });
    const put = () =>
      route.PUT(new NextRequest(`http://localhost/api/crew/workspaces/${ws.id}/preview`, { method: 'PUT', body: JSON.stringify({ port: 3000 }) }), {
        params: Promise.resolve({ id: ws.id }),
      });
    session.user = null;
    expect((await get()).status).toBe(401);
    expect((await put()).status).toBe(401);
    session.user = asOwner(w.stranger);
    expect((await get()).status).toBe(403);
    expect((await put()).status).toBe(403);
    session.user = asMember(w.owner, w.friend);
    expect((await get()).status).toBe(403);
    expect((await put()).status).toBe(403);
    session.user = asOwner(w.owner);
    expect((await get()).status).toBe(403);

    session.user = asMember(w.owner, w.member);
    const res = await get();
    expect(res.status).toBe(200);
    const body = (await res.json()) as { preview: { port: number; url: string; sameSite: boolean }; configured: boolean };
    expect(body.configured).toBe(true);
    expect(body.preview.port).toBe(5173);
    expect(body.preview.url).toMatch(new RegExp(`^https://${HOST.replace(/\./g, '\\.')}/__zs_preview/enter\\?t=`));
    expect(body.preview.url).not.toContain('vercel.run');
    expect(body.preview.sameSite).toBe(false);

    // Sin host configurado no se puede prender (nunca cae a un link público).
    vi.stubEnv('CREW_PREVIEW_HOST', '');
    const off = await put();
    expect(off.status).toBe(503);
    expect(((await off.json()) as { error: string }).error).toBe('preview_not_configured');
  });
});
