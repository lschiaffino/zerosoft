import { describe, expect, it } from 'vitest';
import { COMING_SOON_APPS, PRODUCT_CONFIG } from '@/lib/products';
import en from '@/messages/en/common.json';
import es from '@/messages/es/common.json';
import pt from '@/messages/pt/common.json';
import enPages from '@/messages/en/pages.json';
import esPages from '@/messages/es/pages.json';
import ptPages from '@/messages/pt/pages.json';

/**
 * El sitio no promete apps que todavía no se pueden usar (AGENTS.md: "no claims about features
 * that don't exist"). La sección de la API del inicio decía "usá … Chat, Agents y más por REST" y la
 * página de Lines "Un agente de Agents puede responder en un chat", con las dos Próximamente.
 */
const soonNames = COMING_SOON_APPS.map((k) => PRODUCT_CONFIG[k].name);
const mentions = (text: string) => soonNames.filter((n) => new RegExp(`\\b${n}\\b`).test(text));

describe('el sitio no ofrece apps Próximamente como si ya estuvieran', () => {
  for (const [locale, common, pages] of [
    ['en', en, enPages],
    ['es', es, esPages],
    ['pt', pt, ptPages],
  ] as const) {
    it(`${locale}: la API del inicio y las funciones de Lines`, () => {
      const dev = common.home.dev;
      expect(mentions(`${dev.p} ${dev.b1}`)).toEqual([]);
      const g = pages.products.groups as unknown as Record<string, { t?: string; d?: string }>;
      const lines = Object.keys(g)
        .filter((k) => /^f\d+$/.test(k))
        .map((k) => `${g[k].t ?? ''} ${g[k].d ?? ''}`)
        .join(' ');
      expect(lines.length).toBeGreaterThan(100);
      expect(mentions(lines)).toEqual([]);
    });
  }
});
