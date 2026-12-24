/**
 * Track › Search: issues por ID, título, descripción o comentarios con el extracto que coincide. El texto
 * (extractos, descripción en bloques) y la búsqueda contra la base: dónde coincide cada issue, nunca otro
 * workspace ni un team privado ajeno. Datos inventados.
 */
import { describe, expect, it } from 'vitest';
import { createIssue, createIssueComment, createProject } from '@/lib/track-data';
import { runAsTrackViewer, setProjectVisibility } from '@/lib/track-access';
import { searchIssues } from '@/lib/track-search';
import { descriptionPlainText, excerptAround, foldSearchText, isSearchable, matchIn, normalizeSearchQuery, searchGlob, searchTerms, SEARCH_MAX_TERMS } from '@/lib/track-search-text';
import { issueSearchClause, issueSearchRank } from '@/lib/track-views';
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

describe('track search: palabras', () => {
  it('separa por espacios, respeta las comillas, saca repetidas y tiene un tope', () => {
    expect(searchTerms('  checkout   cards ')).toEqual(['checkout', 'cards']);
    expect(searchTerms('"saved cards" checkout')).toEqual(['saved cards', 'checkout']);
    expect(searchTerms('Login login LOGIN')).toEqual(['Login']);
    expect(searchTerms('')).toEqual([]);
    expect(searchTerms('""')).toEqual([]);
    // Una comilla suelta no rompe nada: se busca la palabra.
    expect(searchTerms('"abierta sin cerrar')).toEqual(['abierta', 'sin', 'cerrar']);
    const many = searchTerms('a1 a2 a3 a4 a5 a6 a7 a8');
    expect(many).toHaveLength(SEARCH_MAX_TERMS);
    expect(many[SEARCH_MAX_TERMS - 1]).toBe('a6 a7 a8');
  });

  it('la consulta pide cada palabra por separado; una sola queda como antes', () => {
    const one = issueSearchClause('login')!;
    const g = searchGlob('login');
    // El ID se busca con LIKE (es ASCII); título, descripción y comentarios con GLOB.
    expect(one.args).toEqual([g, '%login%', g, g, g]);
    const two = issueSearchClause('login "saved cards"')!;
    expect(two.sql.match(/ AND /g)?.length).toBeGreaterThanOrEqual(1);
    const g2 = searchGlob('saved cards');
    expect(two.args).toEqual([g, '%login%', g, g, g, g2, '%saved cards%', g2, g2, g2]);
    expect(issueSearchClause('   ')).toBeNull();
    // Los comodines siguen siendo texto en cada palabra.
    expect(issueSearchClause('100% hecho')!.args[1]).toBe('%100\\%%');
    expect(issueSearchRank('')).toEqual({ sql: '', args: [] });
    expect(issueSearchRank('saved cards').args).toEqual(['saved cards', 'saved cards%', searchGlob('saved cards', 'prefix'), searchGlob('saved'), searchGlob('cards')]);
  });

  it('el patrón no distingue acentos ni mayúsculas y los comodines de GLOB son texto', () => {
    expect(searchGlob('año')).toBe('*[aáàâãäåAÁÀÂÃÄÅ][nñNÑ][oóòôõöOÓÒÔÕÖ]*');
    expect(searchGlob('Ab1', 'prefix')).toBe('[aáàâãäåAÁÀÂÃÄÅ][bB]1*');
    expect(searchGlob('a*?[x]')).toBe('*[aáàâãäåAÁÀÂÃÄÅ][*][?][[][xX]]*');
    expect(foldSearchText('Migración ÑANDÚ')).toBe('migracion nandu');
    expect(foldSearchText('Migración')).toHaveLength('Migración'.length);
  });

  it('extracto y matchIn sin distinguir acentos: lo que se resalta es el texto como está escrito', () => {
    expect(excerptAround('La Migración de datos falló', 'migracion')).toEqual({ before: 'La ', hit: 'Migración', after: ' de datos falló' });
    expect(excerptAround('Revisar la migracion', 'MIGRACIÓN')?.hit).toBe('migracion');
    // Texto con acentos sueltos (NFD): se compara en la forma compuesta.
    expect(excerptAround('Migracio\u0301n lista', 'migracion')?.hit).toBe('Migración');
    const issue = { identifier: 'WEB-1', title: 'Migración de pagos', description: JSON.stringify(blocks('Falta la autenticación')) };
    expect(matchIn(issue, ['migracion'])?.where).toBe('title');
    expect(matchIn(issue, ['migracion', 'autenticacion'])).toMatchObject({ where: 'description', excerpt: { hit: 'autenticación' } });
    expect(searchTerms('Migración migracion MIGRACION')).toEqual(['Migración']);
  });

  it('matchIn con varias palabras: muestra la parte que explica el resultado', () => {
    const issue = { identifier: 'WEB-12', title: 'Checkout fails on saved cards', description: JSON.stringify(blocks('Stripe devuelve card_declined al reintentar')) };
    // Todas en el título: el extracto es del título.
    expect(matchIn(issue, ['cards', 'checkout'])).toMatchObject({ where: 'title', excerpt: { hit: 'cards' } });
    // Una está solo en la descripción: se muestra esa.
    expect(matchIn(issue, ['checkout', 'stripe'])).toMatchObject({ where: 'description', excerpt: { hit: 'Stripe' } });
    // Una no está en el issue: tiene que estar en un comentario, y dice cuál buscar.
    expect(matchIn(issue, ['checkout', 'webhook'])).toEqual({ where: 'comment', excerpt: null, term: 'webhook' });
    // El ID y una palabra del título.
    expect(matchIn(issue, ['web-12', 'checkout'])).toMatchObject({ where: 'title', excerpt: { hit: 'Checkout' } });
    expect(matchIn(issue, ['web-12'])).toEqual({ where: 'identifier', excerpt: null });
    expect(matchIn(issue, [])).toBeNull();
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

  it('varias palabras: en cualquier orden y repartidas entre título, descripción y comentarios', async () => {
    const s = await setup('trs-7');
    // "exportador" está en el título de uno, la descripción de otro y el comentario del tercero.
    const titleWords = await search(s.w.owner.id, s.w.team.id, 'tarda exportador');
    expect(titleWords.hits.map((h) => h.id)).toEqual([s.byTitle.id]);
    expect(titleWords.hits[0]).toMatchObject({ where: 'title' });
    // Una palabra en el título y otra en la descripción del mismo issue.
    const mixed = await search(s.w.owner.id, s.w.team.id, 'otro ECONNRESET');
    expect(mixed.hits.map((h) => h.id)).toEqual([s.byBody.id]);
    expect(mixed.hits[0]).toMatchObject({ where: 'description', excerpt: { hit: 'ECONNRESET' } });
    // Una en el título y otra en un comentario.
    const withComment = await search(s.w.owner.id, s.w.team.id, 'tercer colgado');
    expect(withComment.hits.map((h) => h.id)).toEqual([s.byComment.id]);
    expect(withComment.hits[0]).toMatchObject({ where: 'comment', excerpt: { hit: 'colgado' } });
    // Si una palabra no está en ningún lado, no hay resultado.
    expect((await search(s.w.owner.id, s.w.team.id, 'exportador inexistente')).total).toBe(0);
    // Entre comillas es la frase tal cual.
    expect((await search(s.w.owner.id, s.w.team.id, '"facturas exportador"')).total).toBe(0);
    expect((await search(s.w.owner.id, s.w.team.id, '"exportador de facturas"')).hits.map((h) => h.id)).toEqual([s.byTitle.id]);
  });

  it('los que tienen las palabras en el título van antes que los que las tienen en el texto', async () => {
    const s = await setup('trs-8');
    // El más nuevo coincide solo en la descripción; igual va después del que coincide en el título.
    await createIssue(s.team.id, s.w.owner.id, { title: 'Nuevo sin la palabra', description: blocks('el exportador de facturas otra vez') }, { source: 'app' });
    const res = await search(s.w.owner.id, s.w.team.id, 'facturas exportador');
    expect(res.total).toBe(2);
    expect(res.hits[0]).toMatchObject({ id: s.byTitle.id, where: 'title' });
    expect(res.hits[1]).toMatchObject({ where: 'description' });
  });

  it('los comodines de LIKE y de GLOB se buscan como texto', async () => {
    const s = await setup('trs-6');
    for (const q of ['%%', '__', '**', '??', '[a-z]', '[^x]']) expect((await search(s.w.owner.id, s.w.team.id, q)).total, q).toBe(0);
    const mk = (title: string) => createIssue(s.team.id, s.w.owner.id, { title, description: [] }, { source: 'app' });
    const star = await mk('Precio 5*3 [beta] al 100%');
    expect((await search(s.w.owner.id, s.w.team.id, '5*3')).hits.map((h) => h.id)).toEqual([star.id]);
    expect((await search(s.w.owner.id, s.w.team.id, '[beta]')).hits.map((h) => h.id)).toEqual([star.id]);
    expect((await search(s.w.owner.id, s.w.team.id, '100%')).hits.map((h) => h.id)).toEqual([star.id]);
  });

  it('sin distinguir acentos ni mayúsculas, en el título, la descripción y los comentarios', async () => {
    const s = await setup('trs-7');
    const mk = (title: string, text?: string) => createIssue(s.team.id, s.w.owner.id, { title, description: text ? blocks(text) : [] }, { source: 'app' });
    const title = await mk('Migración del ÑANDÚ');
    const body = await mk('Cuarto tema', 'Falla la autenticación al volver');
    const comment = await mk('Quinto tema');
    await createIssueComment(comment.id, s.w.member.id, { body: 'Pasó otra vez con la CONFIGURAÇÃO nueva' });
    const plain = await mk('Revisar la migracion vieja');
    const ids = async (q: string) => (await search(s.w.owner.id, s.w.team.id, q)).hits.map((h) => h.id).sort();
    // Sin acento encuentra lo acentuado, y con acento encuentra lo que se escribió sin.
    expect(await ids('migracion')).toEqual([title.id, plain.id].sort());
    expect(await ids('MIGRACIÓN')).toEqual([title.id, plain.id].sort());
    expect(await ids('nandu')).toEqual([title.id]);
    expect(await ids('ñandú')).toEqual([title.id]);
    const inBody = await search(s.w.owner.id, s.w.team.id, 'autenticacion');
    expect(inBody.hits.map((h) => [h.id, h.where, h.excerpt?.hit])).toEqual([[body.id, 'description', 'autenticación']]);
    const inComment = await search(s.w.owner.id, s.w.team.id, 'configuracao');
    expect(inComment.hits.map((h) => [h.id, h.where, h.excerpt?.hit])).toEqual([[comment.id, 'comment', 'CONFIGURAÇÃO']]);
    // Varias palabras, cada una en su parte y escritas sin acentos.
    expect(await ids('nandu migracion')).toEqual([title.id]);
    // El título que empieza así sigue primero.
    const ranked = await search(s.w.owner.id, s.w.team.id, 'migracion');
    expect(ranked.hits[0].id).toBe(title.id);
  });
});
