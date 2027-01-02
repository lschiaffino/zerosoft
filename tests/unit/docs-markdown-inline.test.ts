import { describe, expect, it } from 'vitest';
import { marked } from 'marked';
import { blocksToMarkdown, inlineHtmlToMd } from '@/lib/docs-markdown';
import { markdownToBlocks } from '@/lib/docs-import';
import { sanitizeDocsHtml } from '@/lib/docs-sanitize';

/** Lo que muestra un visor de Markdown (GFM) con el export. */
const render = (md: string) => (marked.parseInline(md, { async: false, gfm: true }) as string).trim();
const p = (content: string) => blocksToMarkdown([{ id: 'p', type: 'paragraph', content }]);

describe('Docs: Markdown en línea que se ve bien en cualquier visor', () => {
  it('el código en línea va tal cual, sin barras', () => {
    expect(inlineHtmlToMd('Usá <code>snake_case</code> y <code>*.ts</code>')).toBe('Usá `snake_case` y `*.ts`');
    expect(render(inlineHtmlToMd('<code>a_b[0]</code>'))).toBe('<code>a_b[0]</code>');
  });

  it('código con comillas invertidas usa un cerco más largo', () => {
    const md = inlineHtmlToMd('<code>a`b</code> y <code>`x`</code>');
    expect(md).toBe('``a`b`` y `` `x` ``');
    expect(render(md)).toBe('<code>a`b</code> y <code>`x`</code>');
  });

  it('lo que está dentro del código no suma marcas', () => {
    expect(inlineHtmlToMd('<code><strong>x</strong>_y</code>')).toBe('`x_y`');
  });

  it('los espacios en el borde de una marca quedan afuera', () => {
    const md = inlineHtmlToMd('Hola<strong> mundo </strong>chau');
    expect(md).toBe('Hola **mundo** chau');
    expect(render(md)).toBe('Hola <strong>mundo</strong> chau');
    expect(inlineHtmlToMd('<em><strong>ojo </strong></em>ya')).toBe('***ojo*** ya');
    expect(render(inlineHtmlToMd('<s>viejo </s>nuevo'))).toBe('<del>viejo</del> nuevo');
  });

  it('una marca vacía o de solo espacios no deja asteriscos', () => {
    expect(inlineHtmlToMd('a<strong></strong>b')).toBe('ab');
    expect(inlineHtmlToMd('a<strong> </strong>b')).toBe('a b');
  });

  it('la cursiva en medio de una palabra se ve', () => {
    const md = inlineHtmlToMd('in<em>cre</em>íble');
    expect(render(md)).toBe('in<em>cre</em>íble');
  });

  it('un párrafo que empieza como lista o título sigue siendo párrafo', () => {
    expect(p('2027. Un gran año')).toBe('2027\\. Un gran año\n');
    expect(p('- no es lista')).toBe('\\- no es lista\n');
    expect(p('# no es título')).toBe('\\# no es título\n');
    expect(p('> no es cita')).toBe('\\> no es cita\n');
    expect(p('+ tampoco')).toBe('\\+ tampoco\n');
    expect(p('uno<br>- dos')).toBe('uno  \n\\- dos\n');
    // En medio de la línea no hace falta escapar.
    expect(p('Del 1. al 2. - bien')).toBe('Del 1. al 2. - bien\n');
  });

  it('exportar e importar de nuevo deja el mismo texto', () => {
    const blocks = [
      { id: '1', type: 'paragraph' as const, content: 'Corré <code>npm run a_b</code> con <strong>cuidado </strong>hoy' },
      { id: '2', type: 'paragraph' as const, content: '1. no es lista' },
      { id: '3', type: 'bulleted_list_item' as const, content: 'in<em>cre</em>íble' },
    ];
    const back = markdownToBlocks(blocksToMarkdown(blocks), { sanitize: sanitizeDocsHtml, newId: () => 'x' });
    expect(back.map((b) => [b.type, b.content])).toEqual([
      ['paragraph', 'Corré <code>npm run a_b</code> con <strong>cuidado</strong> hoy'],
      ['paragraph', '1. no es lista'],
      ['bulleted_list_item', 'in<em>cre</em>íble'],
    ]);
  });

  it('los links y las negritas de siempre no cambian', () => {
    expect(inlineHtmlToMd('Hola <strong>mundo</strong> y <a href="https://x.com">link</a>')).toBe('Hola **mundo** y [link](https://x.com)');
    expect(inlineHtmlToMd('<em>ya</em>')).toBe('*ya*');
  });
});
