import { describe, expect, it } from 'vitest';
import { pickViz, progressPercent, vizOptions } from '@/lib/bi/viz';
import { vizSchema } from '@/lib/bi/types';
import type { SchemaColumn } from '@/lib/bi/types';

const cols: SchemaColumn[] = [
  { name: 'month', type: 'date' },
  { name: 'total', type: 'number' },
];

describe('Analytics: visualización Progreso', () => {
  it('se ofrece solo cuando hay una columna numérica', () => {
    expect(vizOptions(cols)).toContain('progress');
    expect(vizOptions([{ name: 'name', type: 'text' }])).not.toContain('progress');
  });

  it('usa la primera columna numérica y cae a tabla sin números', () => {
    expect(pickViz(cols, 1, { type: 'progress' })).toEqual({ type: 'progress', x: -1, ys: [1] });
    expect(pickViz([{ name: 'name', type: 'text' }], 1, { type: 'progress' }).type).toBe('table');
  });

  it('calcula el porcentaje contra la meta y deja pasar de 100', () => {
    expect(progressPercent(25, 100)).toBe(25);
    expect(progressPercent(150, 100)).toBe(150);
    expect(progressPercent(1, 3)).toBe(33);
    expect(progressPercent(-5, 100)).toBe(0);
  });

  it('sin meta válida no hay porcentaje', () => {
    expect(progressPercent(10, undefined)).toBeNull();
    expect(progressPercent(10, 0)).toBeNull();
    expect(progressPercent(10, -3)).toBeNull();
    expect(progressPercent(Number.NaN, 10)).toBeNull();
  });

  it('el esquema guarda la meta y rechaza las inválidas', () => {
    expect(vizSchema.parse({ type: 'progress', goal: 500 }).goal).toBe(500);
    expect(vizSchema.safeParse({ type: 'progress', goal: 0 }).success).toBe(false);
    expect(vizSchema.safeParse({ type: 'progress', goal: -1 }).success).toBe(false);
    expect(vizSchema.parse({ type: 'number' }).goal).toBeUndefined();
  });
});
