import { describe, expect, it } from 'vitest';
import { PNG_MAX_SIDE, pngFileName, pngScale } from '@/components/analytics/insight-png';

describe('Pulse: exportar un insight como PNG', () => {
  it('arma el nombre del archivo con el nombre del insight', () => {
    expect(pngFileName('Weekly signups')).toBe('Weekly-signups.png');
    expect(pngFileName('Altas / bajas (mes)')).toBe('Altas-bajas-mes.png');
    expect(pngFileName('Conversión año')).toBe('Conversión-año.png');
    expect(pngFileName('   ')).toBe('insight.png');
    expect(pngFileName('///')).toBe('insight.png');
    expect(pngFileName('x'.repeat(200))).toBe(`${'x'.repeat(80)}.png`);
  });

  it('dibuja al doble salvo que el lado mayor pase el tope', () => {
    expect(pngScale(800, 400)).toBe(2);
    expect(pngScale(PNG_MAX_SIDE, 100)).toBe(1);
    expect(pngScale(PNG_MAX_SIDE * 2, 100)).toBe(0.5);
    expect(pngScale(0, 0)).toBe(2);
    expect(pngScale(1e9, 1)).toBeGreaterThan(0);
  });
});
