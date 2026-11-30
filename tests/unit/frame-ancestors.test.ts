/**
 * Quién puede enmarcar cada página: las públicas (ayuda, Docs y pizarras compartidas, firmas, facturas, el sitio)
 * solo nuestras propias páginas; las que se embeben a propósito (formularios, reservas, tableros compartidos, videos
 * de Rec) siguen sin restricción; la app y el login, solo la app; OAuth y Send, nadie.
 *
 * Se leen las reglas de next.config.mjs y se aplican como Next: todas las que coinciden, y para un mismo header gana
 * la última.
 */
import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';

// El mismo path-to-regexp con el que Next compara las reglas (viene sin tipos).
const { pathToRegexp } = createRequire(import.meta.url)('next/dist/compiled/path-to-regexp') as { pathToRegexp: (path: string) => RegExp };

type Rule = { source: string; headers: Array<{ key: string; value: string }> };

async function headersFor(path: string): Promise<Record<string, string>> {
  const mod = (await import('../../next.config.mjs')) as { default: { headers: () => Promise<Rule[]> } };
  const out: Record<string, string> = {};
  for (const rule of await mod.default.headers()) {
    if (!pathToRegexp(rule.source).test(path)) continue;
    for (const h of rule.headers) out[h.key.toLowerCase()] = h.value;
  }
  return out;
}

const frameAncestors = async (path: string) => /frame-ancestors ([^;]+)/.exec((await headersFor(path))['content-security-policy'] ?? '')?.[1]?.trim() ?? null;

describe('frame-ancestors por página', () => {
  it('páginas públicas: solo nuestras propias páginas', async () => {
    for (const path of ['/en', '/es/h/acme/getting-started', '/en/h/acme', '/pt/d/abc123', '/en/b/xyz', '/en/sign/tok', '/en/invoice/tok', '/en/quote/tok', '/en/email/unsubscribe', '/en/blog/post', '/en/roadmap/acme', '/en/status/acme', '/careers/acme', '/store/acme']) {
      expect(await frameAncestors(path), path).toBe("'self'");
    }
  });

  it('lo que se embebe por diseño: sin restricción (como antes)', async () => {
    for (const path of ['/en/f/contact-us', '/f/contact-us', '/es/book/ana/intro', '/book/ana/intro', '/en/stats/a/tok', '/en/stats/bi/tok', '/en/v/share1/embed', '/v/share1/embed']) {
      expect(await frameAncestors(path), path).toBeNull();
      expect((await headersFor(path))['x-frame-options'], path).toBeUndefined();
    }
    // Un camino que solo empieza igual sí lleva la regla.
    for (const path of ['/en/forms-guide', '/en/books', '/en/statsx/a']) expect(await frameAncestors(path), path).toBe("'self'");
    // La página de un video (no el embed) no.
    expect(await frameAncestors('/en/v/share1')).toBe("'self'");
  });

  it('la app, el login, OAuth, Send y los iframes con sandbox mantienen sus reglas', async () => {
    expect(await frameAncestors('/en/app/track')).toBe("'self'");
    expect((await headersFor('/en/app/track'))['x-frame-options']).toBe('SAMEORIGIN');
    expect(await frameAncestors('/en/auth/signin')).toBe("'self'");
    expect(await frameAncestors('/en/oauth/authorize')).toBe("'none'");
    expect(await frameAncestors('/en/send/tok')).toBe("'none'");
    expect(await frameAncestors('/sandbox/mermaid.html')).toBe("'self'");
    expect((await headersFor('/sandbox/mermaid.html'))['content-security-policy']).toContain("connect-src 'none'");
  });

  it('la API, los archivos de Next y las rutas con su propia política no llevan esta regla', async () => {
    expect(await frameAncestors('/api/forms/embed.js')).toBeNull();
    expect(await frameAncestors('/_next/static/chunks/main.js')).toBeNull();
    // Archivos subidos (self-host) y la página de un link corto mandan su propia política desde la ruta: un header
    // de next.config la pisaría.
    expect(await frameAncestors('/uploads/files/abc.png')).toBeNull();
    expect(await frameAncestors('/r/promo')).toBeNull();
  });
});
