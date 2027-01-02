import { describe, expect, it } from 'vitest';
import { presentNeedsPeople, slideCount, slideOfBlock, splitSlides, stepSlide } from '@/lib/docs-present';
import type { DocsBlock } from '@/lib/docs-types';

const p = (id: string, content: string, extra: Partial<DocsBlock> = {}): DocsBlock => ({ id, type: 'paragraph', content, ...extra });
const hr = (id: string, extra: Partial<DocsBlock> = {}): DocsBlock => ({ id, type: 'divider', content: '', ...extra });
const ids = (slides: DocsBlock[][]) => slides.map((s) => s.map((b) => b.id));

describe('splitSlides', () => {
  it('splits the page at each top-level divider', () => {
    const blocks = [p('a', 'Intro'), hr('d1'), { id: 'h', type: 'heading', level: 1, content: 'Plan' } as DocsBlock, p('b', 'Steps'), hr('d2'), p('c', 'Thanks')];
    expect(ids(splitSlides(blocks))).toEqual([['a'], ['h', 'b'], ['c']]);
  });

  it('keeps a page without dividers as one slide', () => {
    expect(ids(splitSlides([p('a', 'One'), p('b', 'Two')]))).toEqual([['a', 'b']]);
  });

  it('leaves a divider inside a toggle or a column where it is', () => {
    const blocks = [{ id: 't', type: 'toggle', content: 'More' } as DocsBlock, p('x', 'Inside'), hr('d-in', { indent: 1 }), p('y', 'Still inside', { indent: 1 })];
    expect(ids(splitSlides(blocks))).toEqual([['t', 'x', 'd-in', 'y']]);
  });

  it('drops empty slides from doubled, leading and trailing dividers', () => {
    const blocks = [hr('d0'), p('a', 'A'), hr('d1'), p('e', ''), hr('d2'), hr('d3'), p('b', 'B'), hr('d4')];
    expect(ids(splitSlides(blocks))).toEqual([['a'], ['b']]);
  });

  it('trims empty paragraphs at the edges of a slide, not in the middle', () => {
    const blocks = [p('e1', '<br>'), p('a', 'A'), p('e2', '&nbsp;'), p('b', 'B'), p('e3', ' ')];
    expect(ids(splitSlides(blocks))).toEqual([['a', 'e2', 'b']]);
  });

  it('keeps an empty child paragraph that belongs to a block above it', () => {
    const blocks = [{ id: 't', type: 'toggle', content: 'Notes' } as DocsBlock, p('child', '', { indent: 1 })];
    expect(ids(splitSlides(blocks))).toEqual([['t', 'child']]);
  });

  it('returns no slides for an empty page', () => {
    expect(splitSlides([])).toEqual([]);
    expect(splitSlides([p('e', ''), hr('d')])).toEqual([]);
    expect(slideCount([])).toBe(1);
  });
});

describe('slideOfBlock', () => {
  const blocks = [p('e0', ''), p('a', 'A'), hr('d1'), p('b', 'B'), { id: 't', type: 'toggle', content: 'T' } as DocsBlock, p('tc', 'Inside', { indent: 1 }), hr('d2'), p('c', 'C'), p('e9', '')];

  it('opens the slide that holds the block, nested ones included (the cover is 0)', () => {
    expect(slideOfBlock(blocks, 'a')).toBe(1);
    expect(slideOfBlock(blocks, 'b')).toBe(2);
    expect(slideOfBlock(blocks, 'tc')).toBe(2);
    expect(slideOfBlock(blocks, 'c')).toBe(3);
  });

  it('opens the next slide from a divider or a trimmed empty line, and the last one at the end', () => {
    expect(slideOfBlock(blocks, 'e0')).toBe(1);
    expect(slideOfBlock(blocks, 'd1')).toBe(2);
    expect(slideOfBlock(blocks, 'd2')).toBe(3);
    expect(slideOfBlock(blocks, 'e9')).toBe(3);
  });

  it('falls back to the cover for an unknown block or an empty page', () => {
    expect(slideOfBlock(blocks, 'nope')).toBe(0);
    expect(slideOfBlock([hr('d')], 'd')).toBe(0);
  });
});

describe('stepSlide', () => {
  it('moves within the deck and stops at both ends', () => {
    expect(stepSlide(0, 1, 3)).toBe(1);
    expect(stepSlide(2, 1, 3)).toBe(2);
    expect(stepSlide(0, -1, 3)).toBe(0);
    expect(stepSlide(1, Infinity, 3)).toBe(2);
    expect(stepSlide(2, -Infinity, 3)).toBe(0);
    expect(stepSlide(0, 1, 1)).toBe(0);
  });
});

describe('presentNeedsPeople', () => {
  const dbBlock = (id: string, types: string[], extra: Partial<DocsBlock> = {}): DocsBlock =>
    ({
      id,
      type: 'database',
      content: '',
      db: { title: 'Tasks', properties: [{ id: 'n', name: 'Name', type: 'title' }, ...types.map((t, i) => ({ id: `p${i}`, name: t, type: t }))], rows: [], views: [{ id: 'v', name: '', type: 'table' }] },
      ...extra,
    }) as unknown as DocsBlock;

  it('asks for names when a database, even a nested one, has person columns', () => {
    expect(presentNeedsPeople([p('a', 'Intro'), dbBlock('db', ['person'])])).toBe(true);
    expect(presentNeedsPeople([dbBlock('db', ['created_by'], { indent: 1 })])).toBe(true);
    expect(presentNeedsPeople([dbBlock('db', ['last_edited_by'])])).toBe(true);
  });

  it('skips pages without databases, databases without people and linked views', () => {
    expect(presentNeedsPeople([p('a', 'Intro'), hr('d')])).toBe(false);
    expect(presentNeedsPeople([dbBlock('db', ['select', 'date'])])).toBe(false);
    expect(presentNeedsPeople([dbBlock('db', ['person'], { linked: { page_id: 'x', block_id: 'y' } } as Partial<DocsBlock>)])).toBe(false);
  });
});
