import { describe, expect, it } from 'vitest';
import { createDocPage, searchDocPagesContent } from '@/lib/docs';
import { bestBlockMatch, buildSnippet, rankHits, searchPhrase, searchTokens, type DocsSearchHit } from '@/lib/docs-search';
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
});
