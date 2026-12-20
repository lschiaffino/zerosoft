/**
 * Track › Search: issues por ID, título, descripción o comentarios con el extracto que coincide. El texto
 * (extractos, descripción en bloques) y la búsqueda contra la base: dónde coincide cada issue, nunca otro
 * workspace ni un team privado ajeno. Datos inventados.
 */
import { describe, expect, it } from 'vitest';
import { createIssue, createIssueComment, createProject } from '@/lib/track-data';
import { runAsTrackViewer, setProjectVisibility } from '@/lib/track-access';
import { searchIssues } from '@/lib/track-search';
import { descriptionPlainText, excerptAround, isSearchable, matchIn, normalizeSearchQuery } from '@/lib/track-search-text';
import { workspaceWithMember } from './access-helpers';

const blocks = (...texts: string[]) => texts.map((text) => ({ type: 'paragraph' as const, text }));

describe('track search: texto', () => {
  it('normaliza lo buscado y pide al menos 2 caracteres', () => {
    expect(normalizeSearchQuery('  stack   trace \n')).toBe('stack trace');
    expect(normalizeSearchQuery(null)).toBe('');
    expect(normalizeSearchQuery('x'.repeat(500))).toHaveLength(200);
    expect(isSearchable('a')).toBe(false);
    expect(isSearchable('ab')).toBe(true);
  });

  it('descripción en bloques, texto crudo o vacía', () => {
    expect(descriptionPlainText(JSON.stringify(blocks('Uno', 'Dos')))).toBe('Uno\nDos');
    expect(descriptionPlainText(JSON.stringify([{ type: 'image', url: 'x' }, { type: 'paragraph', text: 'Solo texto' }]))).toBe('Solo texto');
    expect(descriptionPlainText('texto viejo sin JSON')).toBe('texto viejo sin JSON');
    expect(descriptionPlainText('')).toBe('');
    expect(descriptionPlainText(null)).toBe('');
  });

  it('extracto: sin distinguir mayúsculas, en una línea y con puntos suspensivos donde corta', () => {
    expect(excerptAround('El Timeout aparece al guardar', 'timeout')).toEqual({ before: 'El ', hit: 'Timeout', after: ' aparece al guardar' });
    const long = `${'palabra '.repeat(30)}aguja ${'resto '.repeat(30)}`;
    const ex = excerptAround(long, 'aguja', 20)!;
    expect(ex.hit).toBe('aguja');
    expect(ex.before.startsWith('…')).toBe(true);
    expect(ex.after.endsWith('…')).toBe(true);
    // No corta palabras al medio.
    expect(ex.before).toMatch(/^…(palabra )+$/);
    expect(ex.after).toMatch(/^( resto)+…$/);
    expect(excerptAround('línea uno\n\n  línea dos', 'dos')).toEqual({ before: 'línea uno línea ', hit: 'dos', after: '' });
    expect(excerptAround('nada que ver', 'aguja')).toBeNull();
    expect(excerptAround('', 'aguja')).toBeNull();
    // Los caracteres especiales de una expresión regular se buscan tal cual.
    expect(excerptAround('falla en foo(bar)[0].baz', '(bar)[0]')?.hit).toBe('(bar)[0]');
  });

  it('matchIn: primero el ID, después el título y después la descripción', () => {
    const issue = { identifier: 'WEB-12', title: 'Arreglar el login', description: JSON.stringify(blocks('El login falla con WEB mayúsculas')) };
    expect(matchIn(issue, 'web-12')).toEqual({ where: 'identifier', excerpt: null });
    expect(matchIn(issue, 'login')?.where).toBe('title');
    expect(matchIn(issue, 'mayúsculas')).toMatchObject({ where: 'description', excerpt: { hit: 'mayúsculas' } });
    expect(matchIn(issue, 'no está')).toBeNull();
  });
});

describe('track search: contra la base', () => {
  async function setup(label: string) {
    const w = await workspaceWithMember(label);
    const team = await createProject(w.owner.id, w.team.id, { name: `Web ${label}` });
    const mk = (title: string, text?: string) => createIssue(team.id, w.owner.id, { title, description: text ? blocks(text) : [] }, { source: 'app' });
    const byTitle = await mk('El exportador de facturas tarda');
    const byBody = await mk('Otro tema', 'Al guardar aparece ECONNRESET en el log del exportador');
    const byComment = await mk('Tercer tema');
    await createIssueComment(byComment.id, w.member.id, { body: 'Me pasa lo mismo: exportador colgado desde ayer' });
    const none = await mk('Sin relación', 'Nada que buscar acá');
    return { w, team, byTitle, byBody, byComment, none };
  }
  const search = (userId: string, teamId: string, q: string) => runAsTrackViewer(userId, () => searchIssues(teamId, userId, q), 'app');

  it('encuentra por título, descripción y comentario, y dice dónde con su extracto', async () => {
    const s = await setup('trs-1');
    const res = await search(s.w.owner.id, s.w.team.id, 'exportador');
    expect(res.total).toBe(3);
    const by = new Map(res.hits.map((h) => [h.id, h]));
    expect(by.get(s.byTitle.id)).toMatchObject({ where: 'title', excerpt: { hit: 'exportador' } });
    expect(by.get(s.byBody.id)).toMatchObject({ where: 'description', excerpt: { before: 'Al guardar aparece ECONNRESET en el log del ', hit: 'exportador', after: '' } });
    expect(by.get(s.byComment.id)).toMatchObject({ where: 'comment', excerpt: { before: 'Me pasa lo mismo: ', hit: 'exportador' } });
    expect(by.has(s.none.id)).toBe(false);
    expect(by.get(s.byTitle.id)?.teamName).toBe('Web trs-1');
  });

  it('el ID encuentra el issue y va primero', async () => {
    const s = await setup('trs-2');
    const res = await search(s.w.owner.id, s.w.team.id, s.byBody.identifier);
    expect(res.hits[0]).toMatchObject({ id: s.byBody.id, where: 'identifier', excerpt: null });
  });

  it('menos de 2 caracteres o vacío no busca', async () => {
    const s = await setup('trs-3');
    expect(await search(s.w.owner.id, s.w.team.id, 'e')).toEqual({ query: 'e', hits: [], total: 0 });
    expect(await search(s.w.owner.id, s.w.team.id, '   ')).toEqual({ query: '', hits: [], total: 0 });
  });

  it('nunca trae issues de otro workspace', async () => {
    const a = await setup('trs-4a');
    const b = await setup('trs-4b');
    const res = await search(b.w.owner.id, b.w.team.id, 'exportador');
    const mine = new Set([b.byTitle.id, b.byBody.id, b.byComment.id]);
    expect(res.hits.map((h) => h.id).every((id) => mine.has(id))).toBe(true);
    expect(res.hits.some((h) => h.id === a.byTitle.id)).toBe(false);
    expect(res.total).toBe(3);
  });

  it('un team privado solo lo busca quien es miembro: ni el título, ni la descripción, ni el comentario', async () => {
    const s = await setup('trs-5');
    await setProjectVisibility(s.team.id, 'private', s.w.owner.id);
    const outsider = await search(s.w.friend.id, s.w.team.id, 'exportador');
    expect(outsider).toMatchObject({ hits: [], total: 0 });
    expect((await search(s.w.owner.id, s.w.team.id, 'exportador')).total).toBe(3);
  });

  it('los comodines de LIKE se buscan como texto', async () => {
    const s = await setup('trs-6');
    expect((await search(s.w.owner.id, s.w.team.id, '%%')).total).toBe(0);
    expect((await search(s.w.owner.id, s.w.team.id, '__')).total).toBe(0);
  });
});
