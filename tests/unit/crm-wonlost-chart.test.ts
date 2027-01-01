import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import WonLostChart from '@/components/crm/WonLostChart';

/**
 * CRM › Resumen, "Ganados vs perdidos": el gráfico se dibuja al tamaño de su caja (antes un viewBox fijo de 760
 * escalado a la columna dejaba las etiquetas en ~6 px) y, sin deals cerrados en el período, dice eso en vez de
 * mostrar una grilla vacía de 0 a 4.
 */
const months = ['2026-07', '2026-08', '2026-09', '2026-10', '2026-11', '2026-12'];
const render = (data: Array<{ month: string; won: number; lost: number }>, emptyLabel?: string) =>
  renderToStaticMarkup(createElement(WonLostChart, { data, wonLabel: 'Won', lostLabel: 'Lost', emptyLabel, locale: 'en' }));

describe('CRM overview won/lost chart', () => {
  it('without won or lost deals, shows the empty note and no chart', () => {
    const out = render(months.map((month) => ({ month, won: 0, lost: 0 })), 'No deals won or lost in the last 6 months.');
    expect(out).toContain('data-testid="crm-wonlost-empty"');
    expect(out).toContain('No deals won or lost in the last 6 months.');
    expect(out).not.toContain('<svg');
  });

  it('with data, draws one month label per group and bars for won and lost', () => {
    const out = render(months.map((month, i) => ({ month, won: i, lost: i % 2 })), 'empty');
    expect(out).toContain('data-testid="crm-wonlost-chart"');
    expect(out).not.toContain('crm-wonlost-empty');
    expect(out.match(/class="chart-xlabel"/g)).toHaveLength(6);
    expect(out).toMatch(/>Dec</);
    expect(out.match(/class="chart-bar"/g)).toHaveLength(5);
    expect(out.match(/class="chart-bar-lost"/g)).toHaveLength(3);
    // Sin preserveAspectRatio="none": el texto no se estira con la caja.
    expect(out).not.toContain('preserveAspectRatio');
    // La caja que se mide tiene su alto en CSS.
    expect(out).toContain('wonlost-plot');
  });

  it('the Y axis stops just above the busiest month (3 won: 0 to 3, not 0 to 8)', () => {
    const out = render(months.map((month, i) => ({ month, won: i === 5 ? 3 : 0, lost: i === 5 ? 1 : 0 })), 'empty');
    const yLabels = [...out.matchAll(/class="chart-ylabel"[^>]*>([^<]+)</g)].map((m) => m[1]);
    expect(yLabels).toEqual(['0', '1', '2', '3']);
  });
});
