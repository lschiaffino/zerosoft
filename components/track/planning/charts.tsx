'use client';

import { useEffect, useId, useRef, useState } from 'react';

/** Paleta categórica de los segmentos: los colores de las apps (tokens globales). */
export const SERIES = ['var(--c-link)', 'var(--c-track)', 'var(--c-cal)', 'var(--c-crm)', 'var(--c-chat)', 'var(--c-flow)', 'var(--c-notes)', 'var(--c-board)'];

export interface BarDatum {
  key: string;
  label: string;
  value: number;
  segments?: Array<{ key: string; value: number }>;
}

const W = 640;
const DEFAULT_W = W;
const H = 240;
const PAD = { l: 40, r: 8, t: 12, b: 44 };

function niceMax(v: number): number {
  if (v <= 0) return 1;
  const p = 10 ** Math.floor(Math.log10(v));
  const n = v / p;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * p;
}

const fmt = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1));

/**
 * Barras (apiladas si hay segmentos) en SVG. Clic en una barra la elige
 * (onSelect) para ver sus issues; con teclado, cada barra es un botón.
 */
export function BarChart({
  data,
  segmentKeys,
  selected,
  onSelect,
  label,
  unit,
}: {
  data: BarDatum[];
  segmentKeys: Array<{ key: string; label: string }>;
  selected?: string | null;
  onSelect?: (key: string) => void;
  label: string;
  unit: string;
}) {
  const [hover, setHover] = useState<string | null>(null);
  const max = niceMax(Math.max(0, ...data.map((d) => d.value)));
  const innerW = W - PAD.l - PAD.r;
  const innerH = H - PAD.t - PAD.b;
  const slot = innerW / Math.max(1, data.length);
  const bw = Math.max(4, Math.min(48, slot * 0.7));
  const y = (v: number) => PAD.t + innerH - (v / max) * innerH;
  const ticks = [0, max / 2, max];
  const segColor = (k: string) => SERIES[Math.max(0, segmentKeys.findIndex((s) => s.key === k)) % SERIES.length];
  const showEvery = Math.ceil(data.length / 12);
  return (
    <figure className="tp-chart">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={label} className="tp-chart-svg">
        {ticks.map((v) => (
          <g key={v}>
            <line className="chart-grid" x1={PAD.l} x2={W - PAD.r} y1={y(v)} y2={y(v)} />
            <text className="chart-ylabel" x={PAD.l - 6} y={y(v) + 3} textAnchor="end">
              {fmt(v)}
            </text>
          </g>
        ))}
        {data.map((d, i) => {
          const x = PAD.l + slot * i + (slot - bw) / 2;
          const on = selected === d.key || hover === d.key;
          let acc = 0;
          const segs = d.segments?.length ? d.segments : [{ key: '__all', value: d.value }];
          return (
            <g
              key={d.key}
              className={`tp-bar-g${on ? ' on' : ''}`}
              onMouseEnter={() => setHover(d.key)}
              onMouseLeave={() => setHover(null)}
              onClick={() => onSelect?.(d.key)}
            >
              <title>{`${d.label || '—'}: ${fmt(d.value)} ${unit}`}</title>
              <rect x={PAD.l + slot * i} y={PAD.t} width={slot} height={innerH} fill="transparent" />
              {segs.map((s) => {
                const h = (s.value / max) * innerH;
                const yy = PAD.t + innerH - acc - h;
                acc += h;
                return (
                  <rect
                    key={s.key}
                    x={x}
                    y={yy}
                    width={bw}
                    height={Math.max(0, h)}
                    className={s.key === '__all' ? 'chart-bar' : undefined}
                    style={s.key === '__all' ? undefined : { fill: segColor(s.key) }}
                  />
                );
              })}
              {i % showEvery === 0 && (
                <text className="chart-xlabel" x={x + bw / 2} y={H - PAD.b + 14} textAnchor="end" transform={`rotate(-30 ${x + bw / 2} ${H - PAD.b + 14})`}>
                  {(d.label || '—').slice(0, 14)}
                </text>
              )}
            </g>
          );
        })}
      </svg>
      {segmentKeys.length > 0 && <Legend items={segmentKeys.map((s, i) => ({ label: s.label || '—', color: SERIES[i % SERIES.length] }))} />}
      {onSelect && (
        <div className="sr-only">
          {data.map((d) => (
            <button key={d.key} type="button" onClick={() => onSelect(d.key)}>
              {`${d.label || '—'}: ${fmt(d.value)} ${unit}`}
            </button>
          ))}
        </div>
      )}
    </figure>
  );
}

export function Legend({ items }: { items: Array<{ label: string; color: string; dashed?: boolean }> }) {
  return (
    <figcaption className="tp-legend">
      {items.map((it) => (
        <span key={it.label} className="tp-legend-item">
          <span className={`tp-legend-swatch${it.dashed ? ' dashed' : ''}`} style={{ background: it.dashed ? 'transparent' : it.color, borderColor: it.color }} />
          {it.label}
        </span>
      ))}
    </figcaption>
  );
}

export interface ScatterPoint {
  id: string;
  /** Texto del punto (identificador, título y valor) para el tooltip y lectores de pantalla. */
  label: string;
  /** Fecha ISO del eje x. */
  at: string;
  value: number;
}

/** Ancho del contenedor (el SVG no se escala: rótulos legibles a 390 px). */
function useBoxWidth<T extends HTMLElement>() {
  const box = useRef<T>(null);
  const [w, setW] = useState(DEFAULT_W);
  useEffect(() => {
    const el = box.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(([e]) => {
      const next = Math.round(e.contentRect.width);
      if (next > 0) setW(next);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return { box, w };
}

/**
 * Un punto por issue (como el scatter de cycle time de Linear): fecha en x,
 * días en y y la mediana como línea punteada. Clic o Enter en un punto abre el
 * issue; con pocos puntos también se recorren con Tab.
 */
export function ScatterChart({
  points,
  median,
  label,
  medianLabel,
  formatDate,
  hrefOf,
  onOpen,
}: {
  points: ScatterPoint[];
  median: number;
  label: string;
  medianLabel: string;
  formatDate: (iso: string) => string;
  hrefOf: (id: string) => string;
  onOpen: (id: string) => void;
}) {
  const { box, w: W } = useBoxWidth<HTMLElement>();
  const [hover, setHover] = useState<string | null>(null);
  const times = points.map((p) => Date.parse(p.at)).filter((n) => Number.isFinite(n));
  const t0 = times.length ? Math.min(...times) : 0;
  const t1 = times.length ? Math.max(...times) : 1;
  const span = Math.max(1, t1 - t0);
  const max = niceMax(Math.max(median, ...points.map((p) => p.value)));
  const innerW = W - PAD.l - PAD.r - 8;
  const innerH = H - PAD.t - PAD.b;
  const x = (iso: string) => {
    const t = Date.parse(iso);
    return PAD.l + 4 + (t1 === t0 ? innerW / 2 : ((t - t0) / span) * innerW);
  };
  const y = (v: number) => PAD.t + innerH - (v / max) * innerH;
  const ticks = [0, max / 2, max];
  const hovered = points.find((p) => p.id === hover) ?? null;
  // Con muchos puntos, Tab no los recorre uno por uno (la tabla de abajo lleva a los issues).
  const focusable = points.length <= 60;
  return (
    <figure className="tp-chart tp-scatter" ref={box} data-testid="tp-scatter">
      <svg viewBox={`0 0 ${W} ${H}`} role="group" aria-label={label} className="tp-chart-svg">
        {ticks.map((v) => (
          <g key={v} aria-hidden>
            <line className="chart-grid" x1={PAD.l} x2={W - PAD.r} y1={y(v)} y2={y(v)} />
            <text className="chart-ylabel" x={PAD.l - 6} y={y(v) + 3} textAnchor="end">
              {fmt(v)}
            </text>
          </g>
        ))}
        <line className="tp-scatter-median" x1={PAD.l} x2={W - PAD.r} y1={y(median)} y2={y(median)} aria-hidden />
        {points.map((p) => (
          <a
            key={p.id}
            href={hrefOf(p.id)}
            className={`tp-scatter-dot${hover === p.id ? ' on' : ''}`}
            aria-label={p.label}
            tabIndex={focusable ? undefined : -1}
            data-testid="tp-scatter-dot"
            onMouseEnter={() => setHover(p.id)}
            onMouseLeave={() => setHover((h) => (h === p.id ? null : h))}
            onFocus={() => setHover(p.id)}
            onBlur={() => setHover((h) => (h === p.id ? null : h))}
            onClick={(e) => {
              if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
              e.preventDefault();
              onOpen(p.id);
            }}
          >
            {/* Zona de clic más grande que el punto. */}
            <circle cx={x(p.at)} cy={y(p.value)} r={8} fill="transparent" />
            <circle className="tp-scatter-mark" cx={x(p.at)} cy={y(p.value)} r={hover === p.id ? 5 : 3.5} />
          </a>
        ))}
        {times.length > 0 && (
          <g aria-hidden>
            <text className="chart-xlabel" x={PAD.l + 4} y={H - PAD.b + 16} textAnchor="start">
              {formatDate(new Date(t0).toISOString())}
            </text>
            {t1 !== t0 && (
              <text className="chart-xlabel" x={W - PAD.r} y={H - PAD.b + 16} textAnchor="end">
                {formatDate(new Date(t1).toISOString())}
              </text>
            )}
          </g>
        )}
      </svg>
      <figcaption className="tp-legend">
        <span className="tp-legend-item">
          <span className="tp-legend-swatch dashed" style={{ background: 'transparent', borderColor: 'var(--ink)' }} />
          {medianLabel}
        </span>
        <span className="tp-scatter-hover ui-help">
          {hovered ? hovered.label : ''}
        </span>
      </figcaption>
    </figure>
  );
}

export interface LineSeries {
  key: string;
  label: string;
  color: string;
  values: number[];
  area?: boolean;
  dashed?: boolean;
}

/** Líneas acumuladas (burn-up): alcance, empezados y terminados. */
export function LineChart({
  labels,
  series,
  label,
  height,
  legend = true,
}: {
  labels: string[];
  series: LineSeries[];
  label: string;
  height?: number;
  /** Sin leyenda cuando las cifras de al lado ya dicen qué es cada color. */
  legend?: boolean;
}) {
  const id = useId();
  // Con pocos datos, más bajo (no un recuadro enorme para dos puntos).
  const HH = height ?? H;
  // El SVG mide lo que su contenedor (no se escala): los rótulos quedan legibles a 390 px y en la columna angosta.
  const box = useRef<HTMLElement>(null);
  const [W, setW] = useState(DEFAULT_W);
  useEffect(() => {
    const el = box.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(([e]) => {
      const w = Math.round(e.contentRect.width);
      if (w > 0) setW(w);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const max = niceMax(Math.max(0, ...series.flatMap((s) => s.values)));
  const innerW = W - PAD.l - PAD.r;
  const innerH = HH - PAD.t - PAD.b;
  const n = Math.max(1, labels.length - 1);
  const x = (i: number) => PAD.l + (labels.length <= 1 ? innerW / 2 : (innerW * i) / n);
  const y = (v: number) => PAD.t + innerH - (v / max) * innerH;
  const ticks = [0, max / 2, max];
  // Un rótulo de fecha cada ~64 px como mínimo.
  const showEvery = Math.max(1, Math.ceil(labels.length / Math.max(2, Math.floor(innerW / 64))));
  return (
    <figure className="tp-chart" ref={box}>
      <svg viewBox={`0 0 ${W} ${HH}`} role="img" aria-label={label} className="tp-chart-svg">
        {ticks.map((v) => (
          <g key={v}>
            <line className="chart-grid" x1={PAD.l} x2={W - PAD.r} y1={y(v)} y2={y(v)} />
            <text className="chart-ylabel" x={PAD.l - 6} y={y(v) + 3} textAnchor="end">
              {fmt(v)}
            </text>
          </g>
        ))}
        {series.map((s) => {
          const pts = s.values.map((v, i) => `${x(i)},${y(v)}`).join(' ');
          return (
            <g key={s.key}>
              {s.area && s.values.length > 0 && (
                <polygon points={`${x(0)},${y(0)} ${pts} ${x(s.values.length - 1)},${y(0)}`} style={{ fill: s.color, opacity: 0.14 }} />
              )}
              <polyline
                points={pts}
                fill="none"
                style={{ stroke: s.color }}
                strokeWidth={2}
                strokeDasharray={s.dashed ? '5 4' : undefined}
                strokeLinejoin="round"
                vectorEffect="non-scaling-stroke"
              />
            </g>
          );
        })}
        {labels.map((l, i) =>
          i % showEvery === 0 ? (
            <text key={`${id}-${l}`} className="chart-xlabel" x={x(i)} y={HH - PAD.b + 16} textAnchor={i === labels.length - 1 && labels.length > 1 ? "end" : i === 0 && labels.length > 1 ? "start" : "middle"}>
              {l}
            </text>
          ) : null,
        )}
      </svg>
      {legend && <Legend items={series.map((s) => ({ label: s.label, color: s.color, dashed: s.dashed }))} />}
    </figure>
  );
}
