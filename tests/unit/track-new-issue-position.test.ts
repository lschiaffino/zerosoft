import { describe, expect, it } from 'vitest';
import { compareIssues, insertIssueSorted, issueOrderBy } from '@/lib/track-views';

type I = Parameters<typeof compareIssues>[1];
const issue = (id: string, over: Partial<I> = {}): I => ({
  id,
  identifier: `P-${id}`,
  created_at: `2030-01-0${id}T00:00:00.000Z`,
  updated_at: `2030-01-0${id}T00:00:00.000Z`,
  priority: 'none',
  due_date: null,
  sub_order: null,
  ...over,
});

describe('Track: un issue nuevo en orden Manual', () => {
  it('sin orden manual, va abajo (por orden de alta, como los sub-issues)', () => {
    const list = [issue('1'), issue('2'), issue('3')];
    const fresh = issue('9', { created_at: '2030-02-01T00:00:00.000Z' });
    expect(insertIssueSorted(list, fresh, 'manual').map((i) => i.id)).toEqual(['1', '2', '3', '9']);
  });

  it('los ordenados a mano van primero y el nuevo después de todos', () => {
    const list = [issue('3', { sub_order: 1024 }), issue('1', { sub_order: 2048 }), issue('2')];
    const fresh = issue('9', { created_at: '2030-02-01T00:00:00.000Z' });
    expect(insertIssueSorted(list, fresh, 'manual').map((i) => i.id)).toEqual(['3', '1', '2', '9']);
  });

  it('el ORDER BY del servidor coincide: sin orden, el más viejo primero', () => {
    expect(issueOrderBy('manual')).toBe('i.sub_order IS NULL, i.sub_order ASC, i.created_at ASC, i.id ASC');
    expect(Math.sign(compareIssues('manual', issue('1'), issue('2')))).toBe(-1);
  });

  it('Newest sigue poniendo el nuevo arriba', () => {
    const list = [issue('3'), issue('2'), issue('1')];
    expect(insertIssueSorted(list, issue('9', { created_at: '2030-02-01T00:00:00.000Z' }), 'newest')[0].id).toBe('9');
  });
});
