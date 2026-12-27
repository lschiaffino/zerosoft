import { describe, expect, it } from 'vitest';
import { createIssue, createProject, listIssues } from '@/lib/track-data';
import { compareIdentifiers, compareIssues } from '@/lib/track-views';
import { makeUser } from './helpers';

/**
 * Ordenar por ID como Linear: por el número del issue, no por el texto
 * (ENG-2 antes que ENG-10), en la base, en el cliente y en la tabla.
 */
describe('orden por ID', () => {
  it('compareIdentifiers compara el prefijo y después el número', () => {
    const ids = ['ENG-10', 'ENG-2', 'ABC-3', 'ENG-1', 'ENG-11', 'ABC-20'];
    expect([...ids].sort(compareIdentifiers)).toEqual(['ABC-3', 'ABC-20', 'ENG-1', 'ENG-2', 'ENG-10', 'ENG-11']);
    // Un prefijo con guión o sin número no rompe el orden.
    expect(['A-B-10', 'A-B-9', 'X'].sort(compareIdentifiers)).toEqual(['A-B-9', 'A-B-10', 'X']);
  });

  it('compareIssues usa el número del ID', () => {
    const at = '2026-01-01 00:00:00';
    const mk = (id: string, identifier: string) => ({ id, identifier, created_at: at, updated_at: at, priority: 'medium', due_date: null }) as Parameters<typeof compareIssues>[1];
    const list = [mk('a', 'ENG-10'), mk('b', 'ENG-9'), mk('c', 'ENG-100')];
    expect(list.sort((x, y) => compareIssues('identifier', x, y)).map((i) => i.identifier)).toEqual(['ENG-9', 'ENG-10', 'ENG-100']);
  });

  it('la lista ordenada por ID trae ENG-2 antes que ENG-10', async () => {
    const u = await makeUser('idsort');
    const project = await createProject(u.id, null, { name: 'Orden' } as Parameters<typeof createProject>[2]);
    const made: string[] = [];
    for (let n = 0; n < 11; n++) {
      const issue = await createIssue(project.id, u.id, { title: `Issue ${n}` } as Parameters<typeof createIssue>[2]);
      made.push(issue.identifier);
    }
    const expected = [...made].sort(compareIdentifiers);
    // Sanity: con 11 issues el orden por texto y por número difieren.
    expect(expected).not.toEqual([...made].sort());
    const { rows } = await listIssues(project.id, { sort: 'identifier', pageSize: 50 });
    expect(rows.map((r) => r.identifier)).toEqual(expected);
  });
});
