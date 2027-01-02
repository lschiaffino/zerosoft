import { describe, expect, it } from 'vitest';
import { parseBoardListSort, sortBoards } from '@/lib/board-sort';

const b = (name: string, created_at: string, updated_at: string) => ({ name, created_at, updated_at });
const boards = [
  b('beta', '2026-01-02T00:00:00Z', '2026-03-01T00:00:00Z'),
  b('Alpha', '2026-01-03T00:00:00Z', '2026-02-01T00:00:00Z'),
  b('Álamo', '2026-01-01T00:00:00Z', '2026-04-01T00:00:00Z'),
  b('Board 10', '2026-01-04T00:00:00Z', '2026-01-01T00:00:00Z'),
  b('Board 2', '2026-01-05T00:00:00Z', '2026-05-01T00:00:00Z'),
];

describe('sortBoards', () => {
  it('updated: la modificada más reciente primero', () => {
    expect(sortBoards(boards, 'updated').map((x) => x.name)).toEqual(['Board 2', 'Álamo', 'beta', 'Alpha', 'Board 10']);
  });
  it('created: la creada más reciente primero', () => {
    expect(sortBoards(boards, 'created').map((x) => x.name)).toEqual(['Board 2', 'Board 10', 'Alpha', 'beta', 'Álamo']);
  });
  it('name: A a Z sin distinguir mayúsculas y con números en orden natural', () => {
    expect(sortBoards(boards, 'name').map((x) => x.name)).toEqual(['Álamo', 'Alpha', 'beta', 'Board 2', 'Board 10']);
  });
  it('no modifica el arreglo original', () => {
    const copy = [...boards];
    sortBoards(boards, 'name');
    expect(boards).toEqual(copy);
  });
});

describe('parseBoardListSort', () => {
  it('acepta los valores válidos y cae en updated con cualquier otro', () => {
    expect(parseBoardListSort('name')).toBe('name');
    expect(parseBoardListSort('created')).toBe('created');
    expect(parseBoardListSort('bogus')).toBe('updated');
    expect(parseBoardListSort(null)).toBe('updated');
  });
});
