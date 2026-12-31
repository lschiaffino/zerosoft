import { describe, expect, it } from 'vitest';
import { MAX_NAV_IDS, newTaskKey, newTasksAfter, parseTaskNav, parseTaskNavDone, taskNavKey, taskNeighbors } from '@/lib/crew/task-nav';
import type { SeenState } from '@/lib/crew/task-seen';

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

describe('Crew: siguiente nueva (N)', () => {
  const since = '2026-12-30T10:00:00.000Z';
  const after = (min: number) => new Date(Date.parse(since) + min * 60_000).toISOString();

  it('lee las terminadas sin confiar en la forma; lo guardado antes de esto no trae ninguna', () => {
    expect(parseTaskNavDone(null)).toEqual({});
    expect(parseTaskNavDone('no es json')).toEqual({});
    expect(parseTaskNavDone(JSON.stringify({ ids: ['a'] }))).toEqual({});
    expect(parseTaskNavDone(JSON.stringify({ ids: ['a'], done: ['a'] }))).toEqual({});
    // Solo ids de la lista y fechas válidas.
    expect(parseTaskNavDone(JSON.stringify({ ids: ['a', 'b'], done: { a: after(1), b: 'ayer', z: after(2) } }))).toEqual({ a: after(1) });
  });

  it('las nuevas después de la actual, dando la vuelta, nunca la actual', () => {
    const ids = ['a', 'b', 'c', 'd', 'e'];
    const done = { a: after(1), b: after(2), c: after(3), e: after(5) }; // d sigue corriendo
    const seen: SeenState = { since, seen: { b: after(2) } }; // b ya la abriste
    expect(newTasksAfter(ids, done, 'c', seen)).toEqual(['e', 'a']);
    expect(newTasksAfter(ids, done, 'a', seen)).toEqual(['c', 'e']);
    // Fuera de la lista (link directo): desde arriba.
    expect(newTasksAfter(ids, done, 'x', seen)).toEqual(['a', 'c', 'e']);
    expect(newTasksAfter(ids, done, null, seen)).toEqual(['a', 'c', 'e']);
    // Sin base todavía: ninguna.
    expect(newTasksAfter(ids, done, 'c', null)).toEqual([]);
  });

  it('terminadas antes de la base no cuentan, salvo las marcadas como no leídas; un seguimiento nuevo vuelve a contar', () => {
    const ids = ['a', 'b', 'c'];
    const done = { a: '2026-12-29T10:00:00.000Z', b: '2026-12-29T11:00:00.000Z', c: after(9) };
    const seen: SeenState = { since, seen: { c: after(3) }, unread: ['b'] };
    expect(newTasksAfter(ids, done, null, seen)).toEqual(['b', 'c']);
  });

  it('la tecla: n sin modificadores, nunca mientras se escribe', () => {
    expect(newTaskKey(key('n'))).toBe(true);
    expect(newTaskKey(key('N'))).toBe(true);
    expect(newTaskKey(key('j'))).toBe(false);
    expect(newTaskKey(key('n', { metaKey: true }))).toBe(false);
    expect(newTaskKey(key('n', { ctrlKey: true }))).toBe(false);
    expect(newTaskKey(key('n', { altKey: true }))).toBe(false);
    expect(newTaskKey(key('n', { defaultPrevented: true }))).toBe(false);
    expect(newTaskKey(key('n', { isComposing: true }))).toBe(false);
    for (const tagName of ['INPUT', 'TEXTAREA', 'SELECT']) {
      expect(newTaskKey(key('n', { target: { tagName, isContentEditable: false } as unknown as EventTarget }))).toBe(false);
    }
    expect(newTaskKey(key('n', { target: { tagName: 'DIV', isContentEditable: true } as unknown as EventTarget }))).toBe(false);
  });
});
