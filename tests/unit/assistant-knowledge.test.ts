import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { PRODUCT_KNOWLEDGE_GUIDANCE } from '@/lib/assistant/engine';
import { extraKnowledge, findFeatures, pageSettingsText, searchFeatures } from '@/lib/assistant/knowledge';
import { toolCtx } from '@/lib/assistant/registry';
import { ALL_TOOLS, toolsFor } from '@/lib/assistant/tools';
import type { SessionUser } from '@/lib/session';
import { rawMessage } from '@/lib/settings-search-index';
import { settingsRegistry, type MsgRef } from '@/lib/settings-registry';
import { settingsSearchIndex } from '@/lib/settings-search-server';

/**
 * El asistente conoce las funciones del producto (lib/assistant/knowledge.ts):
 * "persikope" lleva a Lines › Ajustes › Migrar de Periskope. Sin modelo: se
 * prueba la búsqueda y la herramienta find_features directo.
 */

const owner = { id: 'kn-owner', email: 'kn-owner@example.com', name: 'Kn', role: 'owner', apps: '*' } as unknown as SessionUser;
const memberWith = (apps: string[]) => ({ ...owner, actingUser: { id: 'kn-m', email: 'kn-m@example.com' }, role: 'member', apps }) as unknown as SessionUser;
const MIGRATE = '/app/lines/settings?tab=migrate';

describe('find_features: Periskope con errores de tipeo', () => {
  for (const q of ['persikope', 'periscope', 'periskop', 'Periskope', 'migrar de persikope', 'how do I import my chats from periscope?']) {
    it(`"${q}" encuentra la migración de Periskope en Lines`, async () => {
      const hits = await findFeatures(owner, 'es', q);
      expect(hits.slice(0, 3).some((h) => h.href.endsWith(MIGRATE))).toBe(true);
    });
  }

  it('explica qué trae y dónde está, con el link en el idioma de la persona', async () => {
    const [hit] = (await findFeatures(owner, 'es', 'persikope')).filter((h) => h.href.endsWith(MIGRATE));
    expect(hit.title).toBe('Migrar de Periskope');
    expect(hit.where).toBe('Lines › Ajustes › Migrar de Periskope');
    expect(hit.href).toBe(`/es${MIGRATE}`);
    expect(hit.about).toMatch(/Periskope/);
    // Lo que la propia pestaña dice: historial de mensajes, notas privadas, respuestas rápidas.
    expect(hit.details).toMatch(/historial/i);
    expect(hit.details).toMatch(/notas privadas/i);
    expect(hit.details).toMatch(/respuestas rápidas/i);
  });

  it('la herramienta del asistente devuelve lo mismo y está para cualquier member', async () => {
    const t = ALL_TOOLS.find((x) => x.name === 'find_features');
    if (!t || t.kind !== 'read') throw new Error('no find_features');
    const out = (await t.run(toolCtx(owner, 'en'), { query: 'persikope' })) as { results: Array<{ href: string; where: string }> };
    expect(out.results.some((r) => r.href === `/en${MIGRATE}` && r.where.startsWith('Lines › Settings'))).toBe(true);
    expect(toolsFor(memberWith(['crm'])).map((x) => x.name)).toContain('find_features');
  });

  it('privacidad: sin Lines no aparece ni la pestaña ni la migración', async () => {
    const hits = await findFeatures(memberWith(['crm']), 'en', 'periskope');
    expect(hits.some((h) => h.href.includes('/app/lines'))).toBe(false);
    expect(extraKnowledge((app) => app !== 'groups').some((i) => i.id === 'migrate-periskope')).toBe(false);
    expect(extraKnowledge(() => true).find((i) => i.id === 'migrate-periskope')?.href).toBe(MIGRATE);
  });
});

describe('find_features: ajustes de varias apps', () => {
  const cases: Array<[string, string, string]> = [
    ['en', 'webhooks', '/app/settings/api'],
    ['en', 'dark mode', '/app/settings/appearance'],
    ['es', 'respuestas rápidas', '/app/lines/settings?tab=quick'],
    ['en', 'quick replies', '/app/inbox/settings'],
    ['en', 'round robin', '/app/crm/settings?tab=automation'],
    ['en', 'jira', '/app/track/settings?tab=import'],
    ['en', 'calendly', '/app/calendar/settings?tab=import'],
    ['en', 'custom domain', '/app/links/settings?tab=domains'],
    ['es', 'vacaciones', '/app/people/settings?tab=policies'],
    ['en', 'inbox-zero', '/app/inbox/settings'],
    ['en', 'hubspot', '/app/settings/import?source=crm:hubspot'],
  ];
  for (const [locale, q, href] of cases) {
    it(`${locale} "${q}" → ${href}`, async () => {
      const hits = await findFeatures(owner, locale, q);
      expect(hits.slice(0, 5).map((h) => h.href.replace(/^\/(en|es|pt)/, '').split('#')[0])).toContain(href);
    });
  }

  it('las apps también se encuentran, por nombre o por la herramienta que reemplazan', async () => {
    const lines = (await findFeatures(owner, 'en', 'Lines')).find((h) => h.href === '/en/app/lines');
    expect(lines?.about).toMatch(/WhatsApp/);
    expect(lines?.about).toMatch(/Replaces Periskope/);
    expect((await findFeatures(owner, 'en', 'linear')).some((h) => h.href === '/en/app/track')).toBe(true);
  });

  it('palabra por palabra cuando la frase entera no encuentra nada', () => {
    const items = extraKnowledge(() => true);
    expect(searchFeatures(items, 'zzzz qqqq')).toEqual([]);
    expect(searchFeatures(items, 'please migrate from notion now')[0].item.id).toBe('migrate-notion');
  });
});

describe('contexto de la página', () => {
  it('en Lines › Ajustes lista las pestañas que ve la persona, Migrar de Periskope incluida', async () => {
    const items = await settingsSearchIndex(owner, 'es');
    const line = pageSettingsText(items, '/es/app/lines/settings?tab=numbers', 'es');
    expect(line).toContain('Lines');
    expect(line).toContain(`Migrar de Periskope → /es${MIGRATE}`);
    expect(line).toContain('Respuestas rápidas');
    // Un member sin rol de admin no ve las pestañas de admin (Migrar es de admin).
    const plain = pageSettingsText(await settingsSearchIndex(memberWith(['groups']), 'es'), '/es/app/lines/inbox', 'es');
    expect(plain).toContain('Respuestas rápidas');
    expect(plain).not.toContain('Migrar de Periskope');
    expect(pageSettingsText(items, '/es/app/settings/profile', 'es')).toContain('platform settings');
    expect(pageSettingsText(items, '/es/precios', 'es')).toBe('');
  });

  it('las instrucciones mandan a buscar antes de decir "no conozco"', () => {
    expect(PRODUCT_KNOWLEDGE_GUIDANCE).toMatch(/find_features/);
    expect(PRODUCT_KNOWLEDGE_GUIDANCE).toMatch(/persikope/);
    expect(PRODUCT_KNOWLEDGE_GUIDANCE).toMatch(/Lines/);
    expect(PRODUCT_KNOWLEDGE_GUIDANCE).toMatch(/Inbox/);
  });

  it('cada párrafo `more` del registro existe en en, es y pt', () => {
    const refs = settingsRegistry().flatMap((d) => d.more ?? []) as MsgRef[];
    expect(refs.length).toBeGreaterThan(0);
    for (const locale of ['en', 'es', 'pt'])
      for (const ref of refs) {
        const file = ref.split(':')[0];
        const messages = { [file]: JSON.parse(readFileSync(path.join(process.cwd(), 'messages', locale, `${file}.json`), 'utf8')) };
        expect(rawMessage(messages, ref), `${locale} ${ref}`).toBeTruthy();
      }
  });
});
