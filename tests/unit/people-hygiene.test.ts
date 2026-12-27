import { describe, expect, it } from 'vitest';
import { dataHygiene, type HygieneInput } from '@/lib/people-hygiene';

const p = (id: string, over: Partial<HygieneInput> = {}): HygieneInput => ({
  id,
  name: id.toUpperCase(),
  status: 'active',
  manager_id: 'boss',
  department: 'Eng',
  location: 'Remote',
  job_title: 'Dev',
  start_date: '2025-01-01',
  work_email: `${id}@x.co`,
  timezone: 'UTC',
  ...over,
});

describe('dataHygiene', () => {
  it('una plantilla completa no tiene vacíos', () => {
    const r = dataHygiene([p('boss', { manager_id: null }), p('a'), p('b')]);
    expect(r).toEqual({ checked: 3, incomplete: 0, issues: [] });
  });

  it('cuenta cada vacío y las fichas incompletas una sola vez', () => {
    const r = dataHygiene([p('boss', { manager_id: null }), p('a', { department: ' ', location: '' }), p('b', { start_date: null })]);
    expect(r.incomplete).toBe(2);
    expect(r.issues.map((i) => [i.check, i.count]).sort()).toEqual([['department', 1], ['location', 1], ['startDate', 1]]);
  });

  it('una sola persona sin manager es la cabeza del organigrama', () => {
    expect(dataHygiene([p('boss', { manager_id: null }), p('a')]).issues).toEqual([]);
    const r = dataHygiene([p('boss', { manager_id: null }), p('a', { manager_id: null }), p('b')]);
    expect(r.issues[0]).toMatchObject({ check: 'manager', count: 2 });
  });

  it('ignora a quienes ya se fueron', () => {
    const r = dataHygiene([p('a', { status: 'terminated', department: '' }), p('b')]);
    expect(r.checked).toBe(1);
    expect(r.issues.some((i) => i.check === 'department')).toBe(false);
  });

  it('muestra hasta cinco fichas por vacío y ordena por cantidad', () => {
    const many = Array.from({ length: 8 }, (_, i) => p(`m${i}`, { timezone: '' }));
    const r = dataHygiene([p('boss', { manager_id: null }), ...many, p('z', { location: '' })]);
    expect(r.issues[0]).toMatchObject({ check: 'timezone', count: 8 });
    expect(r.issues[0].people).toHaveLength(5);
    expect(r.issues[1].check).toBe('location');
  });
});
