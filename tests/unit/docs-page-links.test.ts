import { beforeAll, describe, expect, it } from 'vitest';
import { createDocPage, createDocShare, getDocPage, listDocBacklinks, readableLinkTitles, updateDocPage } from '@/lib/docs';
import { sanitizeBlocks, sanitizeDocsHtml } from '@/lib/docs-sanitize';
import { blocksToMarkdown } from '@/lib/docs-markdown';
import { getHelpArticle } from '@/lib/docs-help';
import { getDocPageRow } from '@/lib/docs';
import {
  isPageLinkId,
  pageLinkHtml,
  pageLinkIds,
  resolveBlocksPageLinks,
  resolvePageLinks,
  blocksPageLinkIds,
  unlinkedSubpages,
  subpageBlockContent,
  subpageBlockTarget,
  subpageBlockTitle,
  withoutSubpageBlocks,
  withSubpageBlock,
} from '@/lib/docs-page-links';
import { makeUser } from './helpers';

const ID = '3f2b8c1e-9a4d-4c2e-8b7a-1d2e3f4a5b6c';
const para = (content: string) => [{ id: crypto.randomUUID(), type: 'paragraph' as const, content }];

describe('Docs: links a página ([[) — sanitización', () => {
  it('conserva el link interno y rehace el href desde el id', () => {
    const html = pageLinkHtml(ID, 'Roadmap');
    expect(html).toBe(`<a href="/app/docs/${ID}" data-page="${ID}">Roadmap</a>`);
    expect(sanitizeDocsHtml(html)).toBe(html);
    // Href manipulado: se ignora, manda el id.
    expect(sanitizeDocsHtml(`<a href="https://evil.example" data-page="${ID}">x</a>`)).toBe(
      `<a href="/app/docs/${ID}" data-page="${ID}">x</a>`,
    );
    expect(sanitizeDocsHtml(`<a href="javascript:alert(1)" data-page="${ID}">x</a>`)).not.toContain('javascript');
  });

  it('rechaza data-page que no es un id interno', () => {
    for (const bad of ['../../api/x', 'javascript:alert(1)', 'a"b', 'x/y', '', 'a'.repeat(65)]) {
      expect(isPageLinkId(bad)).toBe(false);
      const out = sanitizeDocsHtml(`<a href="javascript:alert(1)" data-page="${bad.replace(/"/g, '&quot;')}">t</a>`);
      expect(out).not.toContain('data-page');
      expect(out).not.toContain('javascript');
      expect(out).toContain('t');
    }
    // Sin data-page válido, un link externo sigue siendo externo.
    expect(sanitizeDocsHtml('<a href="https://x.com" data-page="../x">x</a>')).toBe(
      '<a href="https://x.com" target="_blank" rel="noopener noreferrer">x</a>',
    );
  });

  it('el título se escapa y los handlers no sobreviven', () => {
    expect(pageLinkHtml(ID, '<img src=x onerror=alert(1)>')).toContain('&lt;img');
    const out = sanitizeDocsHtml(`<a data-page="${ID}" onclick="x()" style="color:red">T</a>`);
    expect(out).toBe(`<a href="/app/docs/${ID}" data-page="${ID}">T</a>`);
  });
});

describe('Docs: links a página — guardado y resolución', () => {
  // La primera consulta corre las migraciones de la base de test.
  beforeAll(async () => {
    await makeUser('plwarm');
  }, 60_000);

  it('sobrevive guardar y recargar (round-trip por la API de datos)', async () => {
    const u = await makeUser('plink');
    const target = await createDocPage(u.id, { title: 'Destino' });
    const content = `Ver ${pageLinkHtml(target.id, 'Destino')} y seguir`;
    const page = await createDocPage(u.id, { title: 'Origen', content: para(content) });
    const reloaded = await getDocPage(u.id, page.id);
    expect(reloaded!.content[0].content).toBe(content);
    // Re-sanitizar es idempotente.
    expect(sanitizeBlocks(reloaded!.content)[0].content).toBe(content);
    expect(pageLinkIds(reloaded!.content[0].content)).toEqual([target.id]);
  });

  it('resuelve el título actual, o baja a texto plano si no hay destino', () => {
    const html = `a ${pageLinkHtml(ID, 'Viejo')} b`;
    expect(resolvePageLinks(html, () => ({ href: `/es/app/docs/${ID}`, title: 'Nuevo <b>' }))).toBe(
      `a <a href="/es/app/docs/${ID}" data-page="${ID}">Nuevo &lt;b&gt;</a> b`,
    );
    expect(resolvePageLinks(html, () => ({ href: `/app/docs/${ID}` }))).toBe(html);
    // Sin destino: ni id ni href, solo el texto.
    expect(resolvePageLinks(html, () => null)).toBe('a Viejo b');
    // Centro de ayuda: sin data-page.
    expect(resolvePageLinks(html, () => ({ href: '/en/h/acme/slug', title: 'T', keepId: false }))).toBe(
      'a <a href="/en/h/acme/slug" class="docs-page-link">T</a> b',
    );
    // Links normales no se tocan.
    const ext = '<a href="https://x.com" target="_blank" rel="noopener noreferrer">x</a>';
    expect(resolvePageLinks(ext, () => null)).toBe(ext);
  });

  it('centro de ayuda: solo expone destinos publicados', async () => {
    const u = await makeUser('plhelp');
    const pub = await createDocPage(u.id, { title: 'Publicada' });
    const draft = await createDocPage(u.id, { title: 'Borrador secreto' });
    const art = await createDocPage(u.id, {
      title: 'Artículo',
      content: para(`${pageLinkHtml(pub.id, 'Publicada')} ${pageLinkHtml(draft.id, 'Borrador')}`),
    });
    await updateDocPage(u.id, pub.id, { published: true });
    await updateDocPage(u.id, art.id, { published: true });
    const slug = (await getDocPageRow(art.id))!.slug as string;
    const article = (await getHelpArticle(u.id, slug))!;
    expect(Object.keys(article.linkTargets)).not.toContain(draft.id);
    const [b] = resolveBlocksPageLinks(sanitizeBlocks(article.content), (id) => {
      const t = article.linkTargets[id];
      return t ? { href: `/en/h/x/${t.slug}`, title: t.title, keepId: false } : null;
    });
    expect(b.content).toContain(`href="/en/h/x/${article.linkTargets[pub.id].slug}"`);
    expect(b.content).not.toContain(draft.id);
    expect(b.content).not.toContain('Borrador secreto');
    // El título con que se linkeó una página sin publicar tampoco sale: "Private page".
    expect(b.content).toMatch(/<\/a> Private page$/);
    expect(b.content).not.toContain('Borrador');
  });

  it('backlinks: páginas del workspace que linkean a esta', async () => {
    const u = await makeUser('plback');
    const other = await makeUser('plback2');
    const target = await createDocPage(u.id, { title: 'Destino' });
    const src = await createDocPage(u.id, { title: 'Fuente', content: para(pageLinkHtml(target.id, 'Destino')) });
    await createDocPage(u.id, { title: 'Solo texto', content: para(`menciona ${target.id} sin link`) });
    await createDocPage(other.id, { title: 'Ajena', content: para(pageLinkHtml(target.id, 'Destino')) });
    expect((await listDocBacklinks(u.id, target.id)).map((b) => b.id)).toEqual([src.id]);
  });
});

describe('Docs: links a página — export Markdown', () => {
  it('salen como links Markdown normales', () => {
    const blocks = resolveBlocksPageLinks(para(`Ver ${pageLinkHtml(ID, 'Plan [Q3]')}.`), (id) => ({
      href: `https://zerosoft.ai/app/docs/${id}`,
    }));
    expect(blocksToMarkdown(blocks)).toBe(`Ver [Plan \\[Q3\\]](https://zerosoft.ai/app/docs/${ID}).\n`);
  });
});

describe('Docs: export Markdown de un invitado — títulos actuales', () => {
  it('resuelve el título renombrado de páginas que el invitado puede abrir, y solo esas', async () => {
    const owner = await makeUser('plexpo');
    const guest = await makeUser('plexpg');
    const shared = await createDocPage(owner.id, { title: 'Viejo nombre' });
    const hidden = await createDocPage(owner.id, { title: 'Privada' });
    const page = await createDocPage(owner.id, {
      title: 'Compartida',
      content: para(`${pageLinkHtml(shared.id, 'Viejo nombre')} y ${pageLinkHtml(hidden.id, 'Privada')}`),
    });
    await createDocShare(owner.id, page.id, 'user', guest.id, 'view');
    await createDocShare(owner.id, shared.id, 'user', guest.id, 'view');
    await updateDocPage(owner.id, shared.id, { title: 'Nombre nuevo' });
    await updateDocPage(owner.id, hidden.id, { title: 'Privada renombrada' });

    const row = (await getDocPageRow(page.id))!;
    const blocks = (await getDocPage(owner.id, page.id))!.content;
    const titles = await readableLinkTitles({ id: guest.id }, row, blocks);
    expect(titles.get(shared.id)).toBe('Nombre nuevo');
    expect(titles.has(hidden.id)).toBe(false);

    const md = blocksToMarkdown(
      resolveBlocksPageLinks(blocks, (id) => ({ href: `https://z.ai/app/docs/${id}`, title: titles.get(id) ?? null })),
    );
    expect(md).toContain('[Nombre nuevo]');
    expect(md).toContain('[Privada]');
    expect(md).not.toContain('Privada renombrada');

    // El dueño ve todos los títulos actuales.
    const own = await readableLinkTitles({ id: owner.id }, row, blocks);
    expect(own.get(hidden.id)).toBe('Privada renombrada');
  });
});

describe('Docs: subpáginas que el texto no linkea (lista del pie)', () => {
  const A = 'aaaaaaaa-0000-4000-8000-000000000001';
  const B = 'aaaaaaaa-0000-4000-8000-000000000002';
  const C = 'aaaaaaaa-0000-4000-8000-000000000003';
  const pages = [
    { id: A, parent_id: ID },
    { id: B, parent_id: ID },
    { id: C, parent_id: 'otra' },
    { id: ID, parent_id: null },
  ];

  it('lista las hijas directas que el cuerpo no menciona', () => {
    expect(unlinkedSubpages(pages, ID, para('Sin links')).map((p) => p.id)).toEqual([A, B]);
  });

  it('una hija con su link en el texto no se repite en el pie', () => {
    const blocks = para(`Ver ${pageLinkHtml(A, 'Guía')}`);
    expect(unlinkedSubpages(pages, ID, blocks).map((p) => p.id)).toEqual([B]);
  });

  it('cuenta los links del cuerpo de las filas de una base', () => {
    const blocks = [
      {
        id: 'db',
        type: 'database' as const,
        content: '',
        db: { rows: [{ id: 'r1', values: {}, body: para(pageLinkHtml(B, 'Hija')) }] },
      },
    ] as unknown as Parameters<typeof blocksPageLinkIds>[0];
    expect([...blocksPageLinkIds(blocks)]).toEqual([B]);
    expect(unlinkedSubpages(pages, ID, blocks).map((p) => p.id)).toEqual([A]);
  });

  it('un data-page que no es un id interno no cuenta como link', () => {
    const blocks = para('<a href="/x" data-page="../otra">x</a>');
    expect(unlinkedSubpages(pages, ID, blocks).map((p) => p.id)).toEqual([A, B]);
  });
});

describe('Docs: bloque subpágina', () => {
  const link = pageLinkHtml(ID, 'Guía <1> & co');
  it('apunta a una página y guarda su título', () => {
    const block = { type: 'subpage' as const, content: link };
    expect(subpageBlockTarget(block)).toBe(ID);
    expect(subpageBlockTitle(block)).toBe('Guía <1> & co');
    // Un párrafo con el mismo link no es un bloque subpágina.
    expect(subpageBlockTarget({ type: 'paragraph', content: link })).toBeNull();
    expect(subpageBlockTarget({ type: 'subpage', content: 'texto suelto' })).toBeNull();
  });
  it('cuenta como link: la subpágina no se repite en la lista del pie', () => {
    const pages = [{ id: ID, parent_id: 'madre' }];
    expect(unlinkedSubpages(pages, 'madre', [{ id: 'b', type: 'subpage', content: link }])).toEqual([]);
  });
  it('el saneado deja solo el link canónico y nada más', () => {
    const dirty = `<strong>hola</strong> <a href="https://evil.example/x" data-page="${ID}" onclick="x()"><em>Guía</em></a><script>alert(1)</script>`;
    const [out] = sanitizeBlocks([{ id: 'b', type: 'subpage', content: dirty }]);
    expect(out.type).toBe('subpage');
    expect(out.content).toBe(`<a href="/app/docs/${ID}" data-page="${ID}">Guía</a>`);
    expect(subpageBlockContent(out.content)).toBe(out.content);
  });
  it('sin un link a una página (o con dos) queda como párrafo, con su texto', () => {
    const [plain] = sanitizeBlocks([{ id: 'b', type: 'subpage', content: 'solo texto' }]);
    expect(plain).toMatchObject({ type: 'paragraph', content: 'solo texto' });
    const [ext] = sanitizeBlocks([{ id: 'b', type: 'subpage', content: '<a href="https://example.com">x</a>' }]);
    expect(ext.type).toBe('paragraph');
    const other = '11111111-2222-4333-8444-555555555555';
    const [two] = sanitizeBlocks([{ id: 'b', type: 'subpage', content: `${pageLinkHtml(ID, 'a')} ${pageLinkHtml(other, 'b')}` }]);
    expect(two.type).toBe('paragraph');
  });
  it('sale en Markdown como un link', () => {
    expect(blocksToMarkdown([{ id: 'b', type: 'subpage', content: pageLinkHtml(ID, 'Guía') }])).toContain(`[Guía](/app/docs/${ID})`);
  });
  it('withoutSubpageBlocks saca solo el bloque de esa página', () => {
    const other = '11111111-2222-4333-8444-555555555555';
    const blocks = [
      { id: '1', type: 'subpage' as const, content: pageLinkHtml(ID, 'a') },
      { id: '2', type: 'subpage' as const, content: pageLinkHtml(other, 'b') },
      { id: '3', type: 'paragraph' as const, content: `ver ${pageLinkHtml(ID, 'a')}` },
    ];
    expect(withoutSubpageBlocks(blocks, ID).map((b) => b.id)).toEqual(['2', '3']);
    // Sin cambios devuelve la misma lista (no hay nada que guardar).
    expect(withoutSubpageBlocks(blocks, 'no-esta')).toBe(blocks);
  });
});

describe('Docs: mudar una subpágina saca su bloque de la madre vieja', () => {
  it('el bloque se va, el link escrito en el texto queda y la subpágina sigue existiendo', async () => {
    const user = await makeUser();
    const parent = await createDocPage(user.id, { title: 'Madre' });
    const other = await createDocPage(user.id, { title: 'Otra' });
    const child = await createDocPage(user.id, { title: 'Hija', parent_id: parent!.id });
    await updateDocPage(user.id, parent!.id, {
      content: [
        { id: 'a', type: 'paragraph', content: 'Arriba' },
        { id: 's', type: 'subpage', content: pageLinkHtml(child!.id, 'Hija') },
        { id: 'z', type: 'paragraph', content: `ver ${pageLinkHtml(child!.id, 'Hija')}` },
      ],
    });
    expect((await getDocPage(user.id, parent!.id))!.content.map((b) => b.type)).toEqual(['paragraph', 'subpage', 'paragraph']);

    const moved = await updateDocPage(user.id, child!.id, { parent_id: other!.id });
    expect(moved!.parent_id).toBe(other!.id);
    // En la madre nueva la fila queda al final (una sola vez, aunque se vuelva a guardar la mudanza).
    const rows = (await getDocPage(user.id, other!.id))!.content.filter((b) => b.type === 'subpage');
    expect(rows.map((b) => subpageBlockTarget(b))).toEqual([child!.id]);
    const after = (await getDocPage(user.id, parent!.id))!;
    expect(after.content.map((b) => b.id)).toEqual(['a', 'z']);
    expect(after.content[1].content).toContain(`data-page="${child!.id}"`);
    // Mover dentro de la misma madre (o sin cambiar de madre) no toca nada.
    const again = await updateDocPage(user.id, child!.id, { parent_id: other!.id, title: 'Hija 2' });
    expect(again!.title).toBe('Hija 2');
    expect((await getDocPage(user.id, child!.id))!.archived ?? false).toBeFalsy();
    expect((await getDocPage(user.id, other!.id))!.content.filter((b) => b.type === 'subpage')).toHaveLength(1);

    // De vuelta a la primera: la fila pasa de una página a la otra, y a la raíz no deja fila en ningún lado.
    await updateDocPage(user.id, child!.id, { parent_id: parent!.id });
    expect((await getDocPage(user.id, other!.id))!.content.some((b) => b.type === 'subpage')).toBe(false);
    const back = (await getDocPage(user.id, parent!.id))!.content;
    expect(back.filter((b) => b.type === 'subpage').map((b) => subpageBlockTarget(b))).toEqual([child!.id]);
    expect(subpageBlockTitle(back.find((b) => b.type === 'subpage')!)).toBe('Hija 2');
    await updateDocPage(user.id, child!.id, { parent_id: null });
    expect((await getDocPage(user.id, parent!.id))!.content.some((b) => b.type === 'subpage')).toBe(false);
  });

  it('withSubpageBlock la agrega al final, antes de la línea vacía, y no la repite', () => {
    const text = { id: 'a', type: 'paragraph' as const, content: 'Texto' };
    const empty = { id: 'e', type: 'paragraph' as const, content: '' };
    const added = withSubpageBlock([text, empty], ID, 'Guía <1>', 'nuevo');
    expect(added.map((b) => b.id)).toEqual(['a', 'nuevo', 'e']);
    expect(added[1]).toMatchObject({ type: 'subpage', content: pageLinkHtml(ID, 'Guía <1>') });
    expect(withSubpageBlock([text], ID, 'Guía', 'nuevo').map((b) => b.id)).toEqual(['a', 'nuevo']);
    // Ya tiene su fila: la misma lista (nada que guardar). Un link en el texto no cuenta como fila.
    expect(withSubpageBlock(added, ID, 'Guía', 'otro')).toBe(added);
    const linked = [{ id: 'l', type: 'paragraph' as const, content: pageLinkHtml(ID, 'Guía') }];
    expect(withSubpageBlock(linked, ID, 'Guía', 'nuevo')).toHaveLength(2);
    expect(withSubpageBlock([text], 'no es un id', 'x', 'nuevo')).toEqual([text]);
  });
});

describe('Docs: links a página en las celdas de una tabla', () => {
  const OTHER = '7c1d2e3f-4a5b-4c6d-8e7f-9a0b1c2d3e4f';
  const table = (rows: string[][], rich = true) => ({ id: 'tb', type: 'table' as const, content: '', rows, ...(rich ? { cells: 'html' as const } : {}) });

  it('los ids de las celdas cuentan como linkeados; una tabla de texto plano no', () => {
    const rich = table([['a', `Ver ${pageLinkHtml(ID, 'Roadmap')}`], [pageLinkHtml(OTHER, 'Otra'), 'd']]);
    expect([...blocksPageLinkIds([rich])].sort()).toEqual([ID, OTHER].sort());
    // En una tabla vieja la celda es texto: lo que parece un link no lo es.
    expect(blocksPageLinkIds([table([[pageLinkHtml(ID, 'Roadmap')]], false)]).size).toBe(0);
  });

  it('resolver pone el título actual en la celda y no toca las demás', () => {
    const rich = table([['a', `Ver ${pageLinkHtml(ID, 'Viejo')}`], ['c', 'd']]);
    const [out] = resolveBlocksPageLinks([rich], (id) => (id === ID ? { href: `/app/docs/${ID}`, title: 'Nuevo' } : null));
    expect(out.rows![0][1]).toBe(`Ver ${pageLinkHtml(ID, 'Nuevo')}`);
    expect(out.rows![1]).toEqual(['c', 'd']);
    // Sin destino: queda el texto, sin link.
    const [gone] = resolveBlocksPageLinks([rich], () => null);
    expect(gone.rows![0][1]).toBe('Ver Viejo');
    // Un bloque sin links en las celdas vuelve tal cual (misma referencia).
    const plain = table([['a', 'b']]);
    expect(resolveBlocksPageLinks([plain], () => null)[0]).toBe(plain);
  });

  it('una subpágina linkeada en una celda no se lista de nuevo al pie', () => {
    const pages = [{ id: ID, parent_id: 'p' }, { id: OTHER, parent_id: 'p' }];
    const blocks = [table([[pageLinkHtml(ID, 'Hija')]])];
    expect(unlinkedSubpages(pages, 'p', blocks).map((x) => x.id)).toEqual([OTHER]);
  });
});

