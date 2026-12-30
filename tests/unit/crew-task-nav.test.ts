import { describe, expect, it } from 'vitest';
import { MAX_NAV_IDS, parseTaskNav, taskNavKey, taskNeighbors } from '@/lib/crew/task-nav';

const key = (k: string, extra: Partial<{ metaKey: boolean; ctrlKey: boolean; altKey: boolean; defaultPrevented: boolean; isComposing: boolean; target: EventTarget | null }> = {}) => ({
  key: k,
  metaKey: false,
  ctrlKey: false,
  altKey: false,
  defaultPrevented: false,
  isComposing: false,
  target: null,
  ...extra,
});

describe('Crew: tarea anterior / siguiente', () => {
  it('lee lo guardado sin confiar en la forma', () => {
    expect(parseTaskNav(null)).toEqual([]);
    expect(parseTaskNav('no es json')).toEqual([]);
    expect(parseTaskNav('{"ids":"a"}')).toEqual([]);
    expect(parseTaskNav(JSON.stringify({ ids: ['a', 3, '', null, 'b', 'x'.repeat(81)] }))).toEqual(['a', 'b']);
    const many = Array.from({ length: MAX_NAV_IDS + 10 }, (_, i) => `t${i}`);
    expect(parseTaskNav(JSON.stringify({ ids: many }))).toHaveLength(MAX_NAV_IDS);
  });

  it('vecinos: los extremos quedan sin anterior o sin siguiente; fuera de la lista, nada', () => {
    const ids = ['a', 'b', 'c'];
    expect(taskNeighbors(ids, 'a')).toEqual({ prev: null, next: 'b', index: 0, total: 3 });
    expect(taskNeighbors(ids, 'b')).toEqual({ prev: 'a', next: 'c', index: 1, total: 3 });
    expect(taskNeighbors(ids, 'c')).toEqual({ prev: 'b', next: null, index: 2, total: 3 });
    // Una tarea que no estaba en la lista (link directo, ⌘K, otra persona): sin anterior ni siguiente.
    expect(taskNeighbors(ids, 'z')).toEqual({ prev: null, next: null, index: -1, total: 3 });
    expect(taskNeighbors([], 'a').index).toBe(-1);
  });

  it('J siguiente y K anterior, sin modificadores y nunca mientras se escribe', () => {
    expect(taskNavKey(key('j'))).toBe('next');
    expect(taskNavKey(key('k'))).toBe('prev');
    expect(taskNavKey(key('J'))).toBe('next');
    expect(taskNavKey(key('x'))).toBeNull();
    expect(taskNavKey(key('j', { metaKey: true }))).toBeNull();
    expect(taskNavKey(key('j', { ctrlKey: true }))).toBeNull();
    expect(taskNavKey(key('k', { altKey: true }))).toBeNull();
    expect(taskNavKey(key('j', { defaultPrevented: true }))).toBeNull();
    expect(taskNavKey(key('j', { isComposing: true }))).toBeNull();
    for (const tagName of ['INPUT', 'TEXTAREA', 'SELECT']) {
      expect(taskNavKey(key('j', { target: { tagName, isContentEditable: false } as unknown as EventTarget }))).toBeNull();
    }
    expect(taskNavKey(key('j', { target: { tagName: 'DIV', isContentEditable: true } as unknown as EventTarget }))).toBeNull();
    expect(taskNavKey(key('j', { target: { tagName: 'PRE', isContentEditable: false } as unknown as EventTarget }))).toBe('next');
  });
});
