// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { replaceAll, replaceAllInHtml, replaceHtmlRange, replaceOne } from '@/lib/docs-replace';
import type { DocsBlock } from '@/lib/docs-types';

const p = (id: string, content: string, extra: Partial<DocsBlock> = {}): DocsBlock => ({ id, type: 'paragraph', content, ...extra });
const all = () => true;

describe('replaceHtmlRange', () => {
  it('keeps the marks of the first replaced character', () => {
    expect(replaceHtmlRange('a <strong>bold</strong> word', 2, 6, 'new')).toBe('a <strong>new</strong> word');
  });

  it('drops a mark the match covered whole and keeps the start node', () => {
    expect(replaceHtmlRange('he<strong>ll</strong>o!', 0, 5, 'hey')).toBe('hey!');
  });

  it('escapes the new text', () => {
    expect(replaceHtmlRange('R&amp;D team', 0, 3, '<b>&')).toBe('&lt;b&gt;&amp; team');
  });

  it('never touches page links, dates, equations or suggestions', () => {
    expect(replaceHtmlRange('see <a href="/docs/p1" data-page="p1">Plan</a>', 4, 8, 'X')).toBeNull();
    expect(replaceHtmlRange('<span data-tex="x^2">x^2</span>', 0, 1, 'y')).toBeNull();
  });

  it('can delete the match', () => {
    expect(replaceHtmlRange('one two', 3, 7, '')).toBe('one');
  });
});

describe('replaceAllInHtml', () => {
  it('ignores case and accents like find, and counts', () => {
    const r = replaceAllInHtml('Café, cafe and <em>CAFÉ</em>', 'cafe', 'tea');
    expect(r).toEqual({ html: 'tea, tea and <em>tea</em>', count: 3 });
  });

  it('skips matches inside atoms and counts only real changes', () => {
    const r = replaceAllInHtml('Plan and <a href="/docs/p1" data-page="p1">Plan</a>', 'plan', 'Roadmap');
    expect(r.count).toBe(1);
    expect(r.html).toContain('Roadmap and');
    expect(r.html).toContain('>Plan</a>');
  });
});

describe('replaceAll', () => {
  it('covers title, text blocks, captions and both table formats in one result', () => {
    const blocks: DocsBlock[] = [
      p('a', 'old text'),
      { id: 'i', type: 'image', content: '', caption: 'old <strong>pic</strong>' },
      { id: 't', type: 'table', content: '', rows: [['old', 'a < old']] },
      { id: 'r', type: 'table', content: '', cells: 'html', rows: [['<em>old</em>']] } as DocsBlock,
      { id: 'd', type: 'divider', content: 'old' },
    ];
    const r = replaceAll('The old page', blocks, 'old', 'new', all);
    expect(r.count).toBe(6);
    expect(r.title).toBe('The new page');
    expect(r.blocks[0].content).toBe('new text');
    expect(r.blocks[1].caption).toBe('new <strong>pic</strong>');
    expect(r.blocks[2].rows).toEqual([['new', 'a < new']]);
    expect(r.blocks[3].rows).toEqual([['<em>new</em>']]);
    // Un bloque que no muestra su content como texto no se toca.
    expect(r.blocks[4]).toBe(blocks[4]);
  });

  it('skips blocks the person cannot edit', () => {
    const blocks = [p('a', 'old'), p('b', 'old')];
    const r = replaceAll('', blocks, 'old', 'new', (i) => i === 1);
    expect(r.count).toBe(1);
    expect(r.blocks[0]).toBe(blocks[0]);
    expect(r.blocks[1].content).toBe('new');
  });

  it('returns the same blocks when nothing matched', () => {
    const blocks = [p('a', 'text')];
    const r = replaceAll('Title', blocks, 'zzz', 'new', all);
    expect(r.count).toBe(0);
    expect(r.blocks).toBe(blocks);
  });
});

describe('replaceOne', () => {
  it('replaces only the nth match of the field', () => {
    const blocks = [p('a', 'x old y old z'), p('b', 'old')];
    const r = replaceOne('', blocks, { kind: 'content', blockId: 'a' }, 1, 2, 'old', 'new', all);
    expect(r?.blocks[0].content).toBe('x old y new z');
    expect(r?.blocks[1]).toBe(blocks[1]);
  });

  it('does nothing when the page and the saved text disagree on the count', () => {
    const blocks = [p('a', 'old old')];
    expect(replaceOne('', blocks, { kind: 'content', blockId: 'a' }, 0, 3, 'old', 'new', all)).toBeNull();
  });

  it('does nothing without edit access to the block', () => {
    const blocks = [p('a', 'old')];
    expect(replaceOne('', blocks, { kind: 'content', blockId: 'a' }, 0, 1, 'old', 'new', () => false)).toBeNull();
  });

  it('replaces in the title and in one table cell', () => {
    expect(replaceOne('old title', [], { kind: 'title' }, 0, 1, 'old', 'new', all)?.title).toBe('new title');
    const t: DocsBlock = { id: 't', type: 'table', content: '', rows: [['old', 'old']] };
    const r = replaceOne('', [t], { kind: 'cell', blockId: 't', row: 0, col: 1 }, 0, 1, 'old', 'new', all);
    expect(r?.blocks[0].rows).toEqual([['old', 'new']]);
  });
});
