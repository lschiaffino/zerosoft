/**
 * De dónde llegan las cuentas nuevas (lib/signup-source.ts): el script en línea que anota la entrada, la cookie que
 * escribe solo con permiso, la lectura validada de esa cookie y el guardado una vez por cuenta nueva.
 */
import { describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import type { SessionUser } from '@/lib/session';
import { getDb } from '@/lib/db';
import { parseSourceCookie, SOURCE_CAPTURE_SCRIPT, SOURCE_MAX_AGE_S } from '@/lib/signup-source';
import { recordSignupSource } from '@/lib/signup-source-server';
import { makeUser } from './helpers';

const session = vi.hoisted(() => ({ user: null as SessionUser | null }));
vi.mock('@/lib/session', async (orig) => ({ ...((await orig()) as object), getCurrentUser: async () => session.user }));
vi.mock('next/cache', () => ({ revalidatePath: () => undefined }));

/** Corre el script con un document, location y window de mentira. */
function run(opts: { url: string; referrer?: string; cookie?: string }) {
  const written: string[] = [];
  const u = new URL(opts.url);
  const document = {
    referrer: opts.referrer ?? '',
    get cookie() {
      return opts.cookie ?? '';
    },
    set cookie(v: string) {
      written.push(v);
    },
  };
  const location = { search: u.search, hostname: u.hostname, pathname: u.pathname, protocol: u.protocol };
  const window: Record<string, unknown> = {};
  new Function('document', 'location', 'window', SOURCE_CAPTURE_SCRIPT)(document, location, window);
  return { written, src: window.__zsSrc as Record<string, unknown> };
}

describe('el script de la entrada', () => {
  it('anota el dominio de afuera, los UTM, el tipo de id de anuncio (sin su valor) y la primera página', () => {
    const { src, written } = run({
      url: 'https://zerosoft.ai/es/products/inbox?utm_source=newsletter&utm_medium=email&utm_campaign=dic&gclid=SECRET123&ref=amigo',
      referrer: 'https://www.Google.com/search?q=privado',
    });
    expect(src).toMatchObject({ r: 'www.google.com', source: 'newsletter', medium: 'email', campaign: 'dic', c: 'gclid', ref: 'amigo', l: '/es/products/inbox' });
    expect(JSON.stringify(src)).not.toContain('SECRET123');
    expect(JSON.stringify(src)).not.toContain('privado');
    // Sin permiso no escribe nada en el navegador.
    expect(written).toEqual([]);
  });

  it('con permiso escribe la cookie una sola vez (primer contacto)', () => {
    const first = run({ url: 'https://zerosoft.ai/es?utm_source=x', referrer: 'https://news.ycombinator.com/', cookie: 'zs_consent=yes' });
    expect(first.written).toHaveLength(1);
    expect(first.written[0]).toMatch(new RegExp(`^zs_src=.+;path=/;max-age=${SOURCE_MAX_AGE_S};samesite=lax;secure$`));
    expect(parseSourceCookie(first.written[0].split(';')[0].slice('zs_src='.length))).toMatchObject({ referrer: 'news.ycombinator.com', utmSource: 'x', landing: '/es' });
    expect(run({ url: 'https://zerosoft.ai/es?utm_source=y', cookie: 'zs_consent=yes; zs_src=%7B%7D' }).written).toEqual([]);
    expect(run({ url: 'https://zerosoft.ai/es', cookie: 'zs_consent=no' }).written).toEqual([]);
  });

  it('la navegación dentro de zerosoft.ai no cuenta como origen', () => {
    expect(run({ url: 'https://zerosoft.ai/es/blog', referrer: 'https://zerosoft.ai/es' }).src.r).toBeUndefined();
    expect(run({ url: 'https://zerosoft.ai/es/blog', referrer: 'https://feedback.zerosoft.ai/x' }).src.r).toBeUndefined();
  });
});

describe('la cookie del navegador', () => {
  it('valida y recorta lo que llega', () => {
    expect(parseSourceCookie('no es json')).toBeNull();
    expect(parseSourceCookie('[1]')).toBeNull();
    expect(parseSourceCookie(encodeURIComponent(JSON.stringify({ r: 'evil.com/<script>', c: 'otro', l: 'javascript:x', source: 'a'.repeat(500), t: 5 })))).toMatchObject({
      referrer: '',
      clickId: '',
      landing: '',
      firstSeenAt: null,
    });
    expect(parseSourceCookie(JSON.stringify({ source: 'a'.repeat(500) }))!.utmSource).toHaveLength(100);
  });
});

describe('el alta', () => {
  const raw = encodeURIComponent(JSON.stringify({ r: 'www.bing.com', source: 'bing', l: '/es/products/inbox', t: 1767100000 }));

  it('guarda el origen de una cuenta nueva una sola vez', async () => {
    const u = await makeUser('src');
    expect(await recordSignupSource(u.id, raw)).toBe(true);
    expect(await recordSignupSource(u.id, encodeURIComponent(JSON.stringify({ r: 'otro.com' })))).toBe(false);
    const row = (await getDb().prepare('SELECT referrer, utm_source, landing, first_seen_at FROM user_signup_source WHERE user_id = ?').get(u.id)) as Record<string, unknown>;
    expect(row).toMatchObject({ referrer: 'www.bing.com', utm_source: 'bing', landing: '/es/products/inbox', first_seen_at: 1767100000 });
  });

  it('no a una cuenta vieja ni sin cookie', async () => {
    const u = await makeUser('srcold');
    await getDb().prepare("UPDATE users SET created_at = '2026-01-01 10:00:00' WHERE id = ?").run(u.id);
    expect(await recordSignupSource(u.id, raw)).toBe(false);
    expect(await recordSignupSource(u.id, '')).toBe(false);
  });
});

describe('la ruta del alta (/api/onboarding)', () => {
  it('guarda el origen al primer paso del onboarding y borra la cookie', async () => {
    const { POST } = await import('@/app/api/onboarding/route');
    const u = await makeUser('srcroute');
    session.user = { ...u, actingUser: undefined } as unknown as SessionUser;
    const raw = encodeURIComponent(JSON.stringify({ r: 'chatgpt.com', l: '/es/products/inbox', t: 1767100000 }));
    const req = new NextRequest('http://localhost/api/onboarding', {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie: `zs_src=${raw}` },
      body: JSON.stringify({ kind: 'draft', draft: { step: 'mode' } }),
    });
    const res = await POST(req);
    expect(res.headers.get('set-cookie') ?? '').toMatch(/zs_src=;/);
    const row = (await getDb().prepare('SELECT referrer, landing FROM user_signup_source WHERE user_id = ?').get(u.id)) as Record<string, unknown> | undefined;
    expect(row).toMatchObject({ referrer: 'chatgpt.com', landing: '/es/products/inbox' });
    session.user = null;
  });
});
