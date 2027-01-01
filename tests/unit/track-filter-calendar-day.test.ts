import { describe, expect, it } from 'vitest';
import { getDb } from '@/lib/db';
import { createIssue, createProject, listAllIssues } from '@/lib/track-data';
import { normalizeFilter, operatorsFor, tzOffsetParam, type FilterRule } from '@/lib/track-filter';
import { listQuery } from '@/lib/track-issue-list';
import { makeUser } from './helpers';

/**
 * Filtros de fecha por día calendario, como en Linear ("Created is today", "Due is not today"): is / is not con
 * hoy, ayer o un día, y created/updated en el día local de quien mira (el offset que manda la lista), no en UTC.
 */
describe('Track: filtros de fecha por día calendario', () => {
  it('los campos de fecha ofrecen is / is not y before sigue primero', () => {
    expect(operatorsFor('due')).toEqual(['before', 'after', 'is', 'is_not', 'empty', 'not_empty']);
    expect(operatorsFor('created')).toContain('is');
    // Una regla de fecha guardada con "is" ya no se convierte en "before".
    expect(normalizeFilter({ rules: [{ field: 'created', op: 'is', values: ['today'] }] }).rules[0].op).toBe('is');
    expect(normalizeFilter({ rules: [{ field: 'due', op: 'is_not', values: ['-1d'] }] }).rules[0].op).toBe('is_not');
  });

  it('tzOffsetParam acepta minutos enteros dentro de ±14 h y nada más', () => {
    expect(tzOffsetParam('-180')).toBe(-180);
    expect(tzOffsetParam('330')).toBe(330);
    expect(tzOffsetParam('0')).toBe(0);
    expect(tzOffsetParam('841')).toBeUndefined();
    expect(tzOffsetParam('1.5')).toBeUndefined();
    expect(tzOffsetParam('abc')).toBeUndefined();
    expect(tzOffsetParam(null)).toBeUndefined();
  });

  it('listQuery manda el offset cuando lo tiene', () => {
    const q = new URLSearchParams(listQuery({}, { match: 'and', rules: [], q: '' }, 'manual', '2027-01-01', { tzOffset: -180 }));
    expect(q.get('tz')).toBe('-180');
  });

  it('due is / is not, created is today en el día local, y before/after siguen igual', async () => {
    const u = await makeUser('calday');
    const team = await createProject(u.id, null, { name: 'Calendario' });
    const db = getDb();
    const make = async (title: string, due: string | null, createdAt: string) => {
      const issue = await createIssue(team.id, u.id, { title, description: [], priority: 'low' }, { source: 'app' });
      await db.prepare('UPDATE track_issues SET due_date = ?, created_at = ? WHERE id = ?').run(due, createdAt, issue.id);
    };
    // Hoy en Buenos Aires (UTC-3) es el 1 de enero. "late" se creó a las 21:30 locales: en UTC ya es el 2.
    await make('hoy', '2027-01-01', '2027-01-01T12:00:00.000Z');
    await make('late', '2027-01-02', '2027-01-02T00:30:00.000Z');
    await make('ayer', '2026-12-31', '2026-12-31T15:00:00.000Z');
    await make('sin fecha', null, '2026-12-20T15:00:00.000Z');

    const titles = async (rule: FilterRule, tzOffset?: number) =>
      (await listAllIssues(null, u.id, { projectId: team.id, filter: { match: 'and', rules: [rule] }, today: '2027-01-01', tzOffset, pageSize: 50 })).rows
        .map((r) => r.title)
        .sort();

    expect(await titles({ field: 'due', op: 'is', values: ['today'] })).toEqual(['hoy']);
    expect(await titles({ field: 'due', op: 'is', values: ['-1d'] })).toEqual(['ayer']);
    expect(await titles({ field: 'due', op: 'is', values: ['2027-01-02'] })).toEqual(['late']);
    // "is not" también trae los que no tienen fecha, como los demás "is not".
    expect(await titles({ field: 'due', op: 'is_not', values: ['today'] })).toEqual(['ayer', 'late', 'sin fecha']);

    // En el día local (UTC-3), "late" es de hoy; en UTC sería de mañana.
    expect(await titles({ field: 'created', op: 'is', values: ['today'] }, -180)).toEqual(['hoy', 'late']);
    expect(await titles({ field: 'created', op: 'is', values: ['today'] })).toEqual(['hoy']);
    expect(await titles({ field: 'created', op: 'is', values: ['-1d'] }, -180)).toEqual(['ayer']);
    expect(await titles({ field: 'created', op: 'is_not', values: ['today'] }, -180)).toEqual(['ayer', 'sin fecha']);
    // before/after de created también en el día local.
    expect(await titles({ field: 'created', op: 'after', values: ['today'] }, -180)).toEqual([]);
    expect(await titles({ field: 'created', op: 'after', values: ['today'] })).toEqual(['late']);
    expect(await titles({ field: 'due', op: 'before', values: ['today'] })).toEqual(['ayer']);
  }, 60_000);
});
