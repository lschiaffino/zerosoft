import { describe, expect, it } from 'vitest';
import { searchApps } from '@/lib/app-search';
import { getDb } from '@/lib/db';
import { createIssue, createProject } from '@/lib/track-data';
import { makeUser } from './helpers';

/**
 * ⌘K como Linear: el issue cuyo título es exactamente lo que se buscó va
 * primero, aunque otros con esas palabras se hayan tocado después (antes
 * quedaba afuera del tope de 5 por team).
 */
describe('⌘K: título exacto de un issue', () => {
  it('va primero y no lo tapan los actualizados después', async () => {
    const user = await makeUser('cmdkexact');
    const word = `pera${crypto.randomUUID().slice(0, 6)}`;
    const project = await createProject(user.id, null, { name: `Team ${word}` } as Parameters<typeof createProject>[2]);
    const exact = await createIssue(project.id, user.id, { title: `Login ${word}` } as Parameters<typeof createIssue>[2]);
    const others = [];
    for (let n = 0; n < 6; n++) {
      others.push(await createIssue(project.id, user.id, { title: `Login ${word} falla ${n}` } as Parameters<typeof createIssue>[2]));
    }
    const newest = await createIssue(project.id, user.id, { title: `Arreglar login ${word}` } as Parameters<typeof createIssue>[2]);
    // El exacto es el más viejo; uno que solo lo contiene, el más nuevo.
    const db = getDb();
    await db.prepare("UPDATE track_issues SET updated_at = '2020-01-01 00:00:00' WHERE id = ?").run(exact.id);
    await db.prepare("UPDATE track_issues SET updated_at = '2030-01-01 00:00:00' WHERE id = ?").run(newest.id);

    // Mayúsculas y espacios alrededor no importan.
    const ids = (await searchApps(user, `  login ${word.toUpperCase()} `)).filter((i) => i.group === 'issues').map((i) => i.id);
    expect(ids[0]).toBe(exact.id);
    // Después, el resto por actualización: el más nuevo, segundo.
    expect(ids[1]).toBe(newest.id);
    expect(ids).toHaveLength(5);

    // Un ID exacto sigue ganándole a todo.
    const byKey = (await searchApps(user, others[2].identifier)).filter((i) => i.group === 'issues');
    expect(byKey[0]?.id).toBe(others[2].id);
  });
});
