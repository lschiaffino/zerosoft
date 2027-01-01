'use client';

import { useEffect, useRef, useState } from 'react';
import type { WonLostMonth } from '@/lib/crm';
import { chartTicks } from '@/lib/chart-ticks';
import { formatAxis } from '@/lib/utils';

interface WonLostChartProps {
  data: WonLostMonth[];
  wonLabel: string;
  lostLabel: string;
  /** Texto en lugar del gráfico cuando no hubo deals ganados ni perdidos en el período. */
  emptyLabel?: string;
  /** Locale para el nombre de los meses del eje X. */
  locale?: string;
}

/** Ancho con el que se dibuja antes de medir (y sin JS). */
const FALLBACK_W = 760;

/**
 * Barras agrupadas en SVG a mano (sin dependencias): ganados = barra llena,
 * perdidos = barra con borde, un grupo por mes. Se dibuja al tamaño real del
 * contenedor (ResizeObserver), como LinkChartView: con un viewBox fijo de 760
 * escalado a una columna de ~430 px, las etiquetas de los ejes quedaban en 6 px.
 */
export default function WonLostChart({ data, wonLabel, lostLabel, emptyLabel, locale = 'en' }: WonLostChartProps) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const measure = () => {
      const r = el.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) {
        setSize((prev) =>
          prev && prev.w === Math.round(r.width) && prev.h === Math.round(r.height)
            ? prev
            : { w: Math.round(r.width), h: Math.round(r.height) },
        );
      }
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const hasData = data.some((d) => d.won > 0 || d.lost > 0);
  if (!hasData && emptyLabel) {
    return (
      <p className="muted breakdown-empty" data-testid="crm-wonlost-empty">
        {emptyLabel}
      </p>
    );
  }

  const monthFmt = new Intl.DateTimeFormat(locale, { month: 'short', timeZone: 'UTC' });
  const W = size?.w ?? FALLBACK_W;
  const H = size?.h ?? 240;
  const pad = { t: 12, r: 8, b: 26, l: 32 };
  const iw = Math.max(W - pad.l - pad.r, 1);
  const ih = Math.max(H - pad.t - pad.b, 1);
  const baseline = pad.t + ih;

  // Son conteos: marcas enteras con paso 1/2/5 y tope justo sobre el máximo (con 3 deals, de 0 a 3; no de 0 a 8).
  const { top: max, ticks } = chartTicks(Math.max(0, ...data.map((d) => Math.max(d.won, d.lost))));
  const groupW = data.length ? iw / data.length : 0;
  const barW = Math.max(Math.min(groupW / 2 - 8, 28), 4);

  const gridRows = ticks.map((value) => ({ value, y: pad.t + ih - (value / max) * ih }));

  return (
    <div className="wonlost">
      <div ref={wrapRef} className="link-chart-wrap wonlost-plot">
        <svg className="link-chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${wonLabel} / ${lostLabel}`} data-testid="crm-wonlost-chart">
          {gridRows.map((g) => (
            <g key={g.value}>
              <line className="chart-grid" x1={pad.l} x2={pad.l + iw} y1={g.y} y2={g.y} />
              <text className="chart-ylabel" x={pad.l - 8} y={g.y + 4} textAnchor="end">
                {formatAxis(g.value, locale)}
              </text>
            </g>
          ))}
          {data.map((d, i) => {
            const cx = pad.l + i * groupW + groupW / 2;
            const wonH = (d.won / max) * ih;
            const lostH = (d.lost / max) * ih;
            return (
              <g key={d.month}>
                {d.won > 0 && <rect className="chart-bar" x={cx - barW - 3} y={baseline - wonH} width={barW} height={wonH} rx={2} />}
                {d.lost > 0 && <rect className="chart-bar-lost" x={cx + 3} y={baseline - lostH} width={barW} height={lostH} rx={2} />}
                <text className="chart-xlabel" x={cx} y={H - 8} textAnchor="middle">
                  {monthFmt.format(new Date(`${d.month}-01T00:00:00Z`))}
                </text>
              </g>
            );
          })}
        </svg>
      </div>
      <p className="chart-legend mono">
        <span className="legend-item">
          <span className="legend-swatch" aria-hidden /> {wonLabel}
        </span>
        <span className="legend-item">
          <span className="legend-swatch legend-swatch-lost" aria-hidden /> {lostLabel}
        </span>
      </p>
    </div>
  );
}
