import { readFileSync } from 'fs';
import path from 'path';
import { describe, expect, it } from 'vitest';

/**
 * En español el CRM dice "deal(s)" (messages/es/crm.json, cientos de veces): el sitio, el buscador de recientes y
 * los permisos de las API keys decían "negocios" para lo mismo, a veces en la misma pantalla que "deals".
 */
function strings(node: unknown, prefix = ''): Array<[string, string]> {
  if (typeof node === 'string') return [[prefix, node]];
  if (!node || typeof node !== 'object') return [];
  return Object.entries(node as Record<string, unknown>).flatMap(([k, v]) => strings(v, prefix ? `${prefix}.${k}` : k));
}

const read = (file: string) => JSON.parse(readFileSync(path.join(process.cwd(), 'messages', 'es', `${file}.json`), 'utf8'));

describe('CRM: deals, no negocios, en es/common.json', () => {
  it('ningún texto de common dice "negocio(s)"', () => {
    const mixed = strings(read('common')).filter(([, v]) => /\bnegocios?\b/i.test(v));
    expect(mixed).toEqual([]);
  });
  it('el home, el catálogo y los recientes dicen deals', () => {
    const common = read('common');
    expect(common.home.suite.crm.line).toMatch(/\bdeals\b/);
    const kinds = strings(common).filter(([k]) => k.endsWith('kinds.deal'));
    expect(kinds.length).toBeGreaterThan(0);
    for (const [, v] of kinds) expect(v).toBe('Deal');
  });
});

describe('CRM: deals, no negocios, en la página del producto (es/pages.json)', () => {
  it('la página de CRM, su maqueta y el modo sin red dicen deals', () => {
    const pages = read('pages');
    const crmPage = strings(pages.products.crm).filter(([, v]) => /\bnegocios?\b/i.test(v));
    expect(crmPage).toEqual([]);
    expect(pages.mockups.crm.title).toBe('Deals');
    expect(pages.mockups.crm.new).toBe('Crear deal');
    const offline = strings(pages).filter(([k]) => k.endsWith('.offCrm'));
    expect(offline.length).toBeGreaterThan(0);
    for (const [, v] of offline) expect(v).not.toMatch(/\bnegocios?\b/i);
  });
});
