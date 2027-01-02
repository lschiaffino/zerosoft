import { describe, expect, it } from 'vitest';
import { getDb } from '@/lib/db';
import { createIssue, createProject, listAllIssues } from '@/lib/track-data';
import { filterCompleted } from '@/lib/track-issue-list';
import { makeUser } from './helpers';

/**
 * "Completed issues: Past week" (como Linear) muestra los terminados en la última semana: cuenta desde que el
 * issue entró a su status terminado (status_changed_at), no desde su última edición. Antes, cambiarle un label o
 * reordenar los sub-issues del padre de un issue cerrado hace meses lo volvía a mostrar. Los que nacieron
 * terminados (imports, sin fecha de cierre) siguen contando desde updated_at.
 */
describe('Track: terminados de la última semana', () => {
  it('en el cliente, un terminado viejo editado hoy no vuelve; sin status_changed_at sigue updated_at', () => {
    const rows = [
      { id: 'open', status_category: 'todo', created_at: '2026-10-01T00:00:00Z', updated_at: '2026-10-01T00:00:00Z', status_changed_at: '2026-10-01T00:00:00Z' },
      { id: 'old-edited', status_category: 'done', created_at: '2026-10-01T00:00:00Z', updated_at: '2027-01-02T09:00:00Z', status_changed_at: '2026-11-20T10:00:00Z' },
      { id: 'recent', status_category: 'done', created_at: '2026-10-01T00:00:00Z', updated_at: '2026-12-30T10:00:00Z', status_changed_at: '2026-12-30T10:00:00Z' },
      { id: 'recent-cancel', status_category: 'cancelled', created_at: '2026-10-01T00:00:00Z', updated_at: '2026-12-29T10:00:00Z', status_changed_at: '2026-12-29T10:00:00Z' },
      { id: 'legacy-new', status_category: 'done', updated_at: '2026-12-31T10:00:00Z', status_changed_at: null },
      { id: 'legacy-old', status_category: 'done', updated_at: '2026-11-01T10:00:00Z' },
      // Importado ya terminado: nació en ese status (status_changed_at = created_at), cuenta updated_at de la fuente.
      { id: 'imported-recent', status_category: 'done', created_at: '2026-10-05 12:00:00', updated_at: '2026-12-31T08:00:00Z', status_changed_at: '2026-10-05T12:00:00.000Z' },
      { id: 'imported-old', status_category: 'done', created_at: '2026-10-05T12:00:00Z', updated_at: '2026-10-20T08:00:00Z', status_changed_at: '2026-10-05T12:00:00.000Z' },
    ];
    expect(filterCompleted(rows, 'week', '2027-01-02').map((r) => r.id)).toEqual(['open', 'recent', 'recent-cancel', 'legacy-new', 'imported-recent']);
    expect(filterCompleted(rows, 'none', '2027-01-02').map((r) => r.id)).toEqual(['open']);
    expect(filterCompleted(rows, 'all', '2027-01-02')).toHaveLength(8);
  });

  it('en la base, igual: cuenta desde que se terminó, y otra persona no ve nada', async () => {
    const u = await makeUser('donewk');
    const other = await makeUser('donewk-other');
    const team = await createProject(u.id, null, { name: 'Terminados' });
    const db = getDb();
    const done = (await db
      .prepare("SELECT id FROM track_statuses WHERE project_id = ? AND category = 'done' ORDER BY position LIMIT 1")
      .get(team.id)) as { id: string };
    const make = async (title: string, finished: string | null, updatedAt: string, createdAt = '2026-10-01T00:00:00.000Z') => {
      const issue = await createIssue(team.id, u.id, { title, description: [], priority: 'low' }, { source: 'app' });
      if (finished) await db.prepare('UPDATE track_issues SET status_id = ? WHERE id = ?').run(done.id, issue.id);
      await db
        .prepare('UPDATE track_issues SET status_changed_at = ?, updated_at = ?, created_at = ? WHERE id = ?')
        .run(finished ?? createdAt, updatedAt, createdAt, issue.id);
    };
    await make('abierto', null, '2026-10-01T00:00:00.000Z');
    // Terminado en noviembre, con un label cambiado hoy.
    await make('viejo editado', '2026-11-20T10:00:00.000Z', '2027-01-02T09:00:00.000Z');
    await make('reciente', '2026-12-30T10:00:00.000Z', '2026-12-30T10:00:00.000Z');
    // Importado ya terminado (el trigger pone status_changed_at = created_at): cuenta su updated_at.
    await make('importado reciente', '2026-10-05T12:00:00.000Z', '2026-12-31T08:00:00.000Z', '2026-10-05T12:00:00.000Z');

    const titles = async (userId: string, completed: 'all' | 'week' | 'none') =>
      (await listAllIssues(null, userId, { projectId: team.id, completed, today: '2027-01-02', pageSize: 50 })).rows.map((r) => r.title).sort();

    expect(await titles(u.id, 'week')).toEqual(['abierto', 'importado reciente', 'reciente']);
    expect(await titles(u.id, 'none')).toEqual(['abierto']);
    expect(await titles(u.id, 'all')).toEqual(['abierto', 'importado reciente', 'reciente', 'viejo editado']);
    expect(await titles(other.id, 'week')).toEqual([]);
  }, 60_000);
});
