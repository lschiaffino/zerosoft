import { describe, expect, it } from 'vitest';
import { blockDiffText } from '@/lib/docs-diff';
import { blocksToMarkdown } from '@/lib/docs-markdown';
import { mergeBlocksDetailed } from '@/lib/docs-merge';
import { sanitizeBlocks } from '@/lib/docs-sanitize';
import { blockSearchText } from '@/lib/docs-search';
import { cellHtml, cellText, htmlRows, isRichTable, plainCellToHtml, textRows } from '@/lib/docs-table-cells';
import type { DocsBlock } from '@/lib/docs-types';

const plain: DocsBlock = { id: 't', type: 'table', content: '', rows: [['R&D', 'a < b'], ['x\ny', '&lt;']] };
const rich: DocsBlock = {
  id: 't',
  type: 'table',
  content: '',
  cells: 'html',
  rows: [['<strong>R&amp;D</strong>', 'a &lt; b'], ['<a href="https://example.com">sitio</a>', '']],
};

describe('docs table cells: two formats, declared by the block', () => {
  it('a table without the flag is plain text', () => {
    expect(isRichTable(plain)).toBe(false);
    expect(cellText(plain, 'a < b')).toBe('a < b');
    expect(cellHtml(plain, 'a < b')).toBe('a &lt; b');
    // Lo que parece una entidad en texto plano es texto: se ve tal cual.
    expect(cellHtml(plain, '&lt;')).toBe('&amp;lt;');
    expect(htmlRows(plain)).toEqual([['R&amp;D', 'a &lt; b'], ['x\ny', '&amp;lt;']]);
  });
  it('a table with cells html reads as HTML', () => {
    expect(isRichTable(rich)).toBe(true);
    expect(cellHtml(rich, '<strong>x</strong>')).toBe('<strong>x</strong>');
    expect(textRows(rich)).toEqual([['R&D', 'a < b'], ['sitio', '']]);
  });
  it('plain to html and back gives the same text', () => {
    for (const text of ['R&D', 'a < b > c', '&amp; literal', 'dos\nrenglones', '<script>alert(1)</script>']) {
      expect(cellText({ cells: 'html' }, plainCellToHtml(text))).toBe(text);
    }
  });
});

describe('docs table cells: server sanitizing', () => {
  it('keeps formatting and safe links in a rich table', () => {
    const [out] = sanitizeBlocks([rich]);
    expect(out.cells).toBe('html');
    expect(out.rows![0]).toEqual(['<strong>R&amp;D</strong>', 'a &lt; b']);
    expect(out.rows![1][0]).toBe('<a href="https://example.com" target="_blank" rel="noopener noreferrer">sitio</a>');
  });
  it('drops scripts, handlers and unsafe links from rich cells', () => {
    const [out] = sanitizeBlocks([
      {
        id: 't',
        type: 'table',
        content: '',
        cells: 'html',
        rows: [['<script>alert(1)</script>hola', '<a href="javascript:alert(1)">x</a>', '<img src=x onerror=alert(1)>y', '<b onclick="x()">z</b>']],
      },
    ]);
    const all = out.rows![0].join('|');
    expect(all).not.toMatch(/script|javascript:|onerror|onclick|<img/i);
    expect(out.rows![0][0]).toBe('hola');
    expect(out.rows![0][1]).toBe('x');
    expect(out.rows![0][2]).toBe('y');
  });
  it('a plain table stays plain and loses any tag', () => {
    const [out] = sanitizeBlocks([{ id: 't', type: 'table', content: '', rows: [['<strong>a</strong> & b', 'a < b']] }]);
    expect(out.cells).toBeUndefined();
    expect(out.rows).toEqual([['a & b', 'a < b']]);
  });
  it('only a table can declare rich cells, and only as html', () => {
    const [p] = sanitizeBlocks([{ id: 'p', type: 'paragraph', content: 'x', cells: 'html' } as DocsBlock]);
    expect(p.cells).toBeUndefined();
    const [t] = sanitizeBlocks([{ id: 't', type: 'table', content: '', rows: [['<b>a</b>']], cells: 'markdown' } as unknown as DocsBlock]);
    expect(t.cells).toBeUndefined();
    expect(t.rows).toEqual([['a']]);
  });
});

describe('docs table cells: readers', () => {
  it('search and diff see the text, not the tags', () => {
    expect(blockSearchText(rich)).toBe('R&D a < b sitio ');
    expect(blockSearchText(plain)).toContain('a < b');
    expect(blockDiffText(rich)).toBe('R&D | a < b\nsitio | ');
  });
  it('markdown export keeps bold and links of a rich table', () => {
    const md = blocksToMarkdown([rich]);
    expect(md).toContain('**R&D**');
    expect(md).toContain('[sitio](https://example.com)');
    expect(blocksToMarkdown([plain])).toContain('| R&D | a < b |');
  });
});

describe('docs table cells: merge never mixes formats', () => {
  const base: DocsBlock = { id: 't', type: 'table', content: '', rows: [['a', 'b']] };
  it('rows edited as plain on one side and the table converted on the other end up as html', () => {
    // Uno convirtió la tabla (sin cambiar el texto); el otro, con la versión vieja, escribió "a < b".
    const theirs: DocsBlock = { ...base, cells: 'html' };
    const ours: DocsBlock = { ...base, rows: [['a < b', 'b']] };
    const [out] = mergeBlocksDetailed([base], [theirs], [ours]).blocks;
    expect(out.cells).toBe('html');
    expect(out.rows).toEqual([['a &lt; b', 'b']]);
  });
  it('a rich edit over an untouched plain table stays rich', () => {
    const ours: DocsBlock = { ...base, cells: 'html', rows: [['<strong>a</strong>', 'b']] };
    const [out] = mergeBlocksDetailed([base], [base], [ours]).blocks;
    expect(out.cells).toBe('html');
    expect(out.rows).toEqual([['<strong>a</strong>', 'b']]);
  });
});
