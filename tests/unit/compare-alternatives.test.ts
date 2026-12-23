import { describe, expect, it } from 'vitest';
import { getComparisons, otherAlternatives, rivalMatches } from '@/lib/compare';

const byCompetitor = (name: string) => getComparisons().find((c) => c.competitor === name)!;

describe('otherAlternatives', () => {
  it('Metabase: el resto de business intelligence, sin Metabase', () => {
    const o = otherAlternatives(byCompetitor('Metabase'));
    expect(o).not.toBeNull();
    expect(o!.category.slug).toBe('business-intelligence');
    const names = [...o!.openSource, ...o!.sourceAvailable, ...o!.paid].map((p) => p.name);
    expect(names).not.toContain('Metabase');
    expect(names).toContain('Apache Superset');
    expect(o!.count).toBe(names.length);
  });

  it('nunca incluye al competidor y solo usa categorías que cubre la app', () => {
    for (const c of getComparisons()) {
      const o = otherAlternatives(c);
      if (!o) continue;
      expect(o.category.apps, c.competitor).toContain(c.product);
      for (const p of [...o.openSource, ...o.sourceAvailable, ...o.paid]) expect(rivalMatches(c.competitor, p.name), `${c.competitor}: ${p.name}`).toBe(false);
      expect(o.count).toBeGreaterThan(0);
    }
  });
});
