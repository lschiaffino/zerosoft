import { beforeAll, describe, expect, it } from 'vitest';
import { upsertUser } from '@/lib/db';
import { createProject, type ProjectRow } from '@/lib/analytics/projects';
import { createInsight, listInsightLibrary } from '@/lib/analytics/records';
import { EMPTY_LIBRARY_FILTER, filterLibrary, isFiltered, libraryCreators, libraryKinds } from '@/lib/analytics/insight-library';
import { INSIGHT_KINDS, insightQuerySchema, type InsightQuery } from '@/lib/analytics/types';

const rows = [
  { id: '1', name: 'Signups por día', kind: 'trends', createdBy: 'u-ana', creatorName: 'Ana' },
  { id: '2', name: 'Checkout funnel', kind: 'funnel', createdBy: 'u-bob', creatorName: 'Bob' },
  { id: '3', name: 'Weekly retention', kind: 'retention', createdBy: 'u-ana', creatorName: 'Ana' },
  { id: '4', name: 'Pageviews', kind: 'trends', createdBy: 'u-gone', creatorName: null },
  { id: '5', name: 'Revenue SQL', kind: 'sql', createdBy: null, creatorName: null },
];

describe('pulse: lista de insights (filtros puros)', () => {
  it('sin filtros devuelve todo y no cuenta como filtrado', () => {
    expect(filterLibrary(rows, EMPTY_LIBRARY_FILTER)).toHaveLength(5);
    expect(isFiltered(EMPTY_LIBRARY_FILTER)).toBe(false);
    expect(isFiltered({ ...EMPTY_LIBRARY_FILTER, q: '   ' })).toBe(false);
  });

  it('busca en el nombre sin mayúsculas ni tildes', () => {
    expect(filterLibrary(rows, { ...EMPTY_LIBRARY_FILTER, q: 'FUNNEL' }).map((r) => r.id)).toEqual(['2']);
    expect(filterLibrary(rows, { ...EMPTY_LIBRARY_FILTER, q: 'dia' }).map((r) => r.id)).toEqual(['1']);
    expect(filterLibrary(rows, { ...EMPTY_LIBRARY_FILTER, q: 'nada' })).toEqual([]);
  });

  it('filtra por tipo y por autor, y los combina', () => {
    expect(filterLibrary(rows, { ...EMPTY_LIBRARY_FILTER, kind: 'trends' }).map((r) => r.id)).toEqual(['1', '4']);
    expect(filterLibrary(rows, { ...EMPTY_LIBRARY_FILTER, creator: 'u-ana' }).map((r) => r.id)).toEqual(['1', '3']);
    expect(filterLibrary(rows, { q: 'week', kind: 'retention', creator: 'u-ana' }).map((r) => r.id)).toEqual(['3']);
    expect(filterLibrary(rows, { q: '', kind: 'funnel', creator: 'u-ana' })).toEqual([]);
  });

  it('autores: quien mira primero, el resto por nombre, sin los que no tienen nombre', () => {
    expect(libraryCreators(rows, 'u-bob')).toEqual([
      { id: 'u-bob', name: 'Bob', isMe: true },
      { id: 'u-ana', name: 'Ana', isMe: false },
    ]);
    expect(libraryCreators(rows, 'u-nobody').map((c) => c.id)).toEqual(['u-ana', 'u-bob']);
  });

  it('tipos: solo los presentes, en el orden del editor', () => {
    expect(libraryKinds(rows, INSIGHT_KINDS)).toEqual(['trends', 'funnel', 'retention', 'sql']);
    expect(libraryKinds([], INSIGHT_KINDS)).toEqual([]);
  });
});

describe('pulse: lista de insights sobre libsql', () => {
  let project: ProjectRow;
  let other: ProjectRow;
  const q = (x: Record<string, unknown>) => insightQuerySchema.parse(x) as InsightQuery;

  beforeAll(async () => {
    await upsertUser({ id: 'il-owner', email: 'il-owner@test.local', name: 'Owner Name' });
    await upsertUser({ id: 'il-mate', email: 'il-mate@test.local', name: '' });
    project = await createProject('il-owner', 'il-owner', 'Library');
    other = await createProject('il-owner', 'il-owner', 'Library other');
    await createInsight(project.id, 'il-owner', { name: 'Trend', query: q({ kind: 'trends', series: [{ event: '$pageview' }] }) });
    await createInsight(project.id, 'il-mate', { name: 'Funnel', query: q({ kind: 'funnel', steps: [{ event: 'a' }, { event: 'b' }] }) });
    await createInsight(other.id, 'il-owner', { name: 'Elsewhere', query: q({ kind: 'trends', series: [{ event: '$pageview' }] }) });
  });

  it('trae tipo y autor (nombre o, sin nombre, el email) solo del proyecto', async () => {
    const list = await listInsightLibrary(project.id);
    expect(list.map((i) => i.name).sort()).toEqual(['Funnel', 'Trend']);
    const byName = Object.fromEntries(list.map((i) => [i.name, i]));
    expect(byName.Trend).toMatchObject({ kind: 'trends', createdBy: 'il-owner', creatorName: 'Owner Name' });
    expect(byName.Funnel).toMatchObject({ kind: 'funnel', createdBy: 'il-mate', creatorName: 'il-mate@test.local' });
    expect(typeof byName.Trend.updatedAt).toBe('string');
  });
});
