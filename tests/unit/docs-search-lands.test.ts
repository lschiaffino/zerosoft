import { describe, expect, it } from 'vitest';
import { getDb } from '@/lib/db';
import { createDocPage, searchDocPagesContent } from '@/lib/docs';
import {
  NO_SEARCH_FILTERS,
  bestBlockMatch,
  buildSnippet,
  hasSearchFilters,
  parseSearchFilters,
  rankHits,
  searchFiltersQuery,
  searchPhrase,
  searchTokens,
  type DocsSearchHit,
} from '@/lib/docs-search';
import type { DocsBlock } from '@/lib/docs-types';
import { makeUser } from './helpers';

const para = (id: string, content: string): DocsBlock => ({ id, type: 'paragraph', content });

describe('Docs: la búsqueda lleva al lugar donde está lo buscado', () => {
  it('la frase es la consulta normalizada; una sola palabra no es una frase', () => {
    expect(searchPhrase('  Plan   de Acción ')).toBe('plan de accion');
    expect(searchPhrase('plan')).toBeNull();
    expect(searchPhrase('   ')).toBeNull();
  });

  it('el fragmento va donde está la frase, no en la primera palabra suelta', () => {
    const text = `Notas del lunes sobre el plan viejo. ${'Relleno sin relación. '.repeat(12)}Acordamos el plan de acción para marzo y quién lo lleva.`;
    const tokens = searchTokens('plan de acción');
    const snip = buildSnippet(text, tokens, 60, searchPhrase('plan de acción'))!;
    expect(snip).toContain('plan de acción para marzo');
    expect(snip).not.toContain('Notas del lunes');
    expect(snip.startsWith('…')).toBe(true);
  });

  it('sin la frase, el fragmento va donde hay más palabras de la búsqueda juntas', () => {
    const text = `El precio se discutió. ${'Otra cosa distinta. '.repeat(12)}Subimos el plan anual: precio nuevo desde enero.`;
    const snip = buildSnippet(text, searchTokens('precio anual'), 60, searchPhrase('precio anual'))!;
    expect(snip).toContain('plan anual: precio nuevo');
    expect(snip).not.toContain('se discutió');
  });

  it('una palabra muy repetida no rompe nada y el fragmento sigue acotado', () => {
    const text = 'de '.repeat(4000) + 'la clave está acá';
    const snip = buildSnippet(text, searchTokens('de clave'), 60, searchPhrase('de clave'))!;
    expect(snip.length).toBeLessThan(260);
  });

  it('el mejor bloque es el que tiene la frase; si no, el que tiene más palabras', () => {
    const blocks = [para('a', 'El plan viejo'), para('b', 'Nada que ver'), para('c', 'Acordamos el <strong>plan de acción</strong>'), para('d', 'plan de acción otra vez')];
    const tokens = searchTokens('plan de acción');
    expect(bestBlockMatch(blocks, tokens, searchPhrase('plan de acción'))).toMatchObject({ blockId: 'c', phrase: true });
    // Sin frase: el bloque con más palabras gana, y a igualdad el primero.
    const loose = [para('a', 'precio'), para('b', 'precio del plan anual'), para('c', 'anual precio')];
    expect(bestBlockMatch(loose, searchTokens('precio anual'), searchPhrase('precio anual'))).toMatchObject({ blockId: 'b', phrase: false, count: 2 });
    // Ningún bloque tiene alguna palabra.
    expect(bestBlockMatch(blocks, searchTokens('inexistente'), null)).toBeNull();
    // Una celda de tabla cuenta como texto de su bloque.
    const table: DocsBlock = { id: 't', type: 'table', content: '', rows: [['Etapa', 'Dueña'], ['Lanzamiento', 'Ana']] };
    expect(bestBlockMatch([para('a', 'x'), table], searchTokens('lanzamiento'), null)).toMatchObject({ blockId: 't' });
  });

  it('en el orden, la frase tal cual va antes que las palabras sueltas, y el título antes que todo', () => {
    const hit = (id: string, extra: Partial<DocsSearchHit>): DocsSearchHit => ({ id, title: id, icon: null, parent_id: null, updated_at: '2026-01', match: 'content', snippet: null, ...extra });
    const ranked = rankHits([
      hit('sueltas-nueva', { updated_at: '2026-05' }),
      hit('frase-vieja', { phrase: true, updated_at: '2026-02' }),
      hit('titulo', { match: 'title', updated_at: '2026-01' }),
      hit('frase-nueva', { phrase: true, updated_at: '2026-03' }),
    ]);
    expect(ranked.map((h) => h.id)).toEqual(['titulo', 'frase-nueva', 'frase-vieja', 'sueltas-nueva']);
  });

  it('un resultado por contenido trae el bloque donde está y el fragmento de ese bloque', async () => {
    const owner = await makeUser('srchland');
    const filler = Array.from({ length: 30 }, (_, i) => para(`f${i}`, `Relleno número ${i} con el plan de siempre.`));
    const page = await createDocPage(owner.id, {
      title: 'Minuta',
      content: [...filler, para('target', 'Acordamos el plan de acción para marzo.'), para('z', 'Fin')],
    });
    const scattered = await createDocPage(owner.id, {
      title: 'Otra',
      content: [para('p1', 'Un plan cualquiera'), para('p2', 'La acción de ayer, de paso')],
    });

    const hits = await searchDocPagesContent(owner.id, 'plan de acción');
    // La página con la frase va primero aunque la otra sea más nueva.
    expect(hits.map((h) => h.id)).toEqual([page.id, scattered.id]);
    expect(hits[0]).toMatchObject({ match: 'content', block_id: 'target', phrase: true });
    expect(hits[0].snippet).toContain('plan de acción para marzo');
    expect(hits[0].snippet).not.toContain('Relleno');
    // Palabras repartidas en dos bloques: sin frase, y el fragmento junta el texto de la página.
    expect(hits[1].phrase).toBeUndefined();
    expect(hits[1].block_id).toBeTruthy();

    // Un resultado por título no lleva a un bloque.
    const byTitle = await searchDocPagesContent(owner.id, 'minuta');
    expect(byTitle[0]).toMatchObject({ id: page.id, match: 'title' });
    expect(byTitle[0].block_id).toBeUndefined();
  });

  it('otra persona no encuentra el texto ni el bloque de una página ajena', async () => {
    const owner = await makeUser('srchpriv');
    const other = await makeUser('srchprivo');
    await createDocPage(owner.id, { title: 'Privada', content: [para('s', 'El secreto del plan de acción')] });
    expect(await searchDocPagesContent(other.id, 'plan de acción')).toEqual([]);
    expect(await searchDocPagesContent(other.id, 'secreto')).toEqual([]);
  });

  it('los filtros acotan: fecha de edición, solo títulos, teamspace y orden', async () => {
    const owner = await makeUser('srchfilt');
    const old = await createDocPage(owner.id, { title: 'Presupuesto viejo', content: [para('a', 'Nada')] });
    const fresh = await createDocPage(owner.id, { title: 'Notas', content: [para('b', 'El presupuesto nuevo')] });
    const team = await createDocPage(owner.id, { title: 'Presupuesto del equipo', content: [para('c', 'Nada')] });
    const db = getDb();
    const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString();
    await db.prepare('UPDATE docs_pages SET created_at = ?, updated_at = ? WHERE id = ?').run(daysAgo(90), daysAgo(40), old.id);
    await db.prepare('UPDATE docs_pages SET created_at = ?, updated_at = ? WHERE id = ?').run(daysAgo(2), daysAgo(1), fresh.id);
    await db.prepare('UPDATE docs_pages SET created_at = ?, updated_at = ?, teamspace_id = ? WHERE id = ?').run(daysAgo(10), daysAgo(3), 'ts-equipo', team.id);
    const ids = async (f: Partial<typeof NO_SEARCH_FILTERS>, hide?: string[]) =>
      (await searchDocPagesContent(owner.id, 'presupuesto', 20, hide, { ...NO_SEARCH_FILTERS, ...f })).map((h) => h.id);

    // Sin filtros: títulos primero (el más nuevo arriba) y después el contenido.
    expect(await ids({})).toEqual([team.id, old.id, fresh.id]);
    expect(await ids({ days: 7 })).toEqual([team.id, fresh.id]);
    expect(await ids({ days: 30, titleOnly: true })).toEqual([team.id]);
    expect(await ids({ titleOnly: true })).toEqual([team.id, old.id]);
    expect(await ids({ teamspace: 'ts-equipo' })).toEqual([team.id]);
    expect(await ids({ teamspace: 'none' })).toEqual([old.id, fresh.id]);
    expect(await ids({ sort: 'edited' })).toEqual([fresh.id, team.id, old.id]);
    expect(await ids({ sort: 'edited_asc' })).toEqual([old.id, team.id, fresh.id]);
    expect(await ids({ sort: 'created' })).toEqual([fresh.id, team.id, old.id]);
    // Pedir un teamspace que la persona no ve no lo muestra: el filtro se suma a lo oculto.
    expect(await ids({ teamspace: 'ts-equipo' }, ['ts-equipo'])).toEqual([]);
    expect(await ids({}, ['ts-equipo'])).toEqual([old.id, fresh.id]);
  });

  it('por persona: las páginas que creó o donde fue la última en editar el texto, sin ampliar lo que se ve', async () => {
    const owner = await makeUser('srchby');
    const ana = await makeUser('srchbya');
    const outsider = await makeUser('srchbyo');
    const mine = await createDocPage(owner.id, { title: 'Informe del dueño', content: [para('a', 'Nada')] }, { actorId: owner.id });
    const hers = await createDocPage(owner.id, { title: 'Informe de Ana', content: [para('b', 'Nada')] }, { actorId: ana.id });
    const edited = await createDocPage(owner.id, { title: 'Informe editado por Ana', content: [para('c', 'Nada')] }, { actorId: owner.id });
    // Página de antes de la columna: sin creador, cuenta quien editó el texto por última vez.
    const legacy = await createDocPage(owner.id, { title: 'Informe viejo', content: [para('d', 'Nada')] });
    const db = getDb();
    await db.prepare('UPDATE docs_pages SET content_by = ? WHERE id = ?').run(ana.id, edited.id);
    await db.prepare('UPDATE docs_pages SET content_by = ? WHERE id = ?').run(owner.id, legacy.id);
    const ids = async (person: string | null, as = owner.id) =>
      (await searchDocPagesContent(as, 'informe', 20, undefined, { ...NO_SEARCH_FILTERS, person })).map((h) => h.id).sort();

    expect(await ids(null)).toEqual([mine.id, hers.id, edited.id, legacy.id].sort());
    expect(await ids(ana.id)).toEqual([hers.id, edited.id].sort());
    expect(await ids(owner.id)).toEqual([mine.id, edited.id, legacy.id].sort());
    expect(await ids(outsider.id)).toEqual([]);
    // Otro workspace no encuentra nada aunque pida a la persona correcta.
    expect(await ids(ana.id, outsider.id)).toEqual([]);
    // El creador queda guardado y no cambia al editar.
    const row = (await db.prepare('SELECT created_by FROM docs_pages WHERE id = ?').get(hers.id)) as { created_by: string | null };
    expect(row.created_by).toBe(ana.id);
  });

  it('los filtros de la URL: lo desconocido cae al valor sin filtro', () => {
    expect(parseSearchFilters(new URLSearchParams('sort=nope&days=3&titles=si'))).toEqual(NO_SEARCH_FILTERS);
    const f = parseSearchFilters(new URLSearchParams('sort=edited_asc&days=30&titles=1&teamspace=abc'));
    expect(f).toEqual({ sort: 'edited_asc', days: 30, titleOnly: true, teamspace: 'abc', person: null });
    // La persona viaja por su id; algo con otra forma no filtra.
    const byPerson = parseSearchFilters(new URLSearchParams('person=u_123-ab'));
    expect(byPerson.person).toBe('u_123-ab');
    expect(hasSearchFilters(byPerson)).toBe(true);
    expect(parseSearchFilters(new URLSearchParams(`q=x${searchFiltersQuery(byPerson)}`))).toEqual(byPerson);
    expect(parseSearchFilters(new URLSearchParams("person=' OR 1=1")).person).toBeNull();
    expect(hasSearchFilters(f)).toBe(true);
    expect(hasSearchFilters(NO_SEARCH_FILTERS)).toBe(false);
    expect(searchFiltersQuery(NO_SEARCH_FILTERS)).toBe('');
    expect(parseSearchFilters(new URLSearchParams(`q=x${searchFiltersQuery(f)}`))).toEqual(f);
  });
});
