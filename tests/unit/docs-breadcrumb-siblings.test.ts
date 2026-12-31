import { describe, expect, it } from 'vitest';
import { SIBLINGS_MAX, siblingItems } from '@/lib/docs-breadcrumb-siblings';

const row = (id: string, title = id, icon: string | null = null) => ({ id, title, icon });

describe('siblingItems', () => {
  it('keeps the sidebar order and marks the open page', () => {
    expect(siblingItems([row('a'), row('b', 'B', '📄'), row('c')], 'b', 'Untitled')).toEqual([
      { id: 'a', title: 'a', icon: null, current: false },
      { id: 'b', title: 'B', icon: '📄', current: true },
      { id: 'c', title: 'c', icon: null, current: false },
    ]);
  });

  it('names untitled pages (blank or only spaces)', () => {
    expect(siblingItems([row('a', ''), row('b', '   ')], 'x', 'Untitled').map((r) => r.title)).toEqual(['Untitled', 'Untitled']);
  });

  it('caps a huge list but still shows the open page at the end', () => {
    const rows = Array.from({ length: SIBLINGS_MAX + 50 }, (_, i) => row(`p${i}`));
    const out = siblingItems(rows, `p${SIBLINGS_MAX + 10}`, 'Untitled');
    expect(out).toHaveLength(SIBLINGS_MAX + 1);
    expect(out.at(-1)).toMatchObject({ id: `p${SIBLINGS_MAX + 10}`, current: true });
    expect(out.filter((r) => r.current)).toHaveLength(1);
  });

  it('does not invent the open page when the server did not list it', () => {
    expect(siblingItems([row('a')], 'gone', 'Untitled')).toEqual([{ id: 'a', title: 'a', icon: null, current: false }]);
    expect(siblingItems([], 'gone', 'Untitled')).toEqual([]);
  });
});
