'use client';

import { useMemo, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import Chart from '@/components/analytics/Chart';
import { chartDateLabel, spansYears } from '@/lib/chart-dates';
import { formatValue, pickViz, progressPercent } from '@/lib/bi/viz';
import type { BiResult, Viz } from '@/lib/bi/types';
import DownloadButtons, { type ServerExport } from './DownloadButtons';

const PAGE = 50;

function toNumber(v: unknown): number {
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? n : 0;
}

/** Resultado de una pregunta: número, gráfico o tabla paginada, con descarga en CSV, Excel o JSON. */
export default function ResultView({ result, viz, compact = false, title, server }: { result: BiResult; viz: Viz; compact?: boolean; title?: string; server?: ServerExport }) {
  const t = useTranslations('bi.result');
  const view = <ResultBody result={result} viz={viz} compact={compact} title={title} server={server} />;
  if (compact || !result.rows.length || pickViz(result.columns, result.rows.length, viz).type === 'table') return view;
  // Número o gráfico: la descarga va abajo (en la tabla va en su pie).
  const n = String(result.rows.length);
  return (
    <>
      {view}
      <div className="bi-table-foot bi-result-foot">
        <span className="bi-muted">{result.truncated ? t('rowsTruncated', { n }) : t('rows', { n })}</span>
        <DownloadButtons result={result} name={title} server={server} />
      </div>
    </>
  );
}

function ResultBody({ result, viz, compact, title, server }: { result: BiResult; viz: Viz; compact: boolean; title?: string; server?: ServerExport }) {
  const t = useTranslations('bi.result');
  const locale = useLocale();
  const resolved = useMemo(() => pickViz(result.columns, result.rows.length, viz), [result, viz]);
  const { columns, rows } = result;

  if (!rows.length) return <p className="bi-empty-result">{t('noRows')}</p>;

  if (resolved.type === 'number') {
    const col = resolved.ys[0];
    return (
      <div className="bi-number" data-testid="bi-number">
        <span className="bi-number-value">{formatValue(rows[0][col], locale)}</span>
        <span className="bi-number-label">{title ?? columns[col]?.name}</span>
      </div>
    );
  }

  if (resolved.type === 'progress') {
    const col = resolved.ys[0];
    const value = toNumber(rows[0][col]);
    const pct = progressPercent(value, viz.goal);
    return (
      <div className="bi-progress" data-testid="bi-progress">
        <span className="bi-number-value">{formatValue(value, locale)}</span>
        <span className="bi-number-label">{title ?? columns[col]?.name}</span>
        {pct === null ? (
          <p className="bi-muted bi-progress-hint" data-testid="bi-progress-nogoal">{t('progressNoGoal')}</p>
        ) : (
          <>
            <div className="bi-progress-head">
              <span className="bi-progress-pct" data-testid="bi-progress-pct">{pct}%</span>
              <span className="bi-muted">{t('progressGoal', { goal: formatValue(viz.goal, locale) })}</span>
            </div>
            <div
              className="bi-funnel-track bi-progress-track"
              role="progressbar"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={Math.min(100, pct)}
              aria-label={t('progressLabel', { name: title ?? columns[col]?.name ?? '' })}
            >
              <span className={`bi-funnel-bar${pct >= 100 ? ' done' : ''}`} style={{ width: `${Math.min(100, pct)}%` }} />
            </div>
          </>
        )}
      </div>
    );
  }

  if (resolved.type === 'line' || resolved.type === 'bar' || resolved.type === 'area') {
    const xCol = columns[resolved.x];
    const raw = rows.slice(0, 500).map((r) => r[resolved.x]);
    const isDate = xCol.type === 'date';
    const withYear = isDate && spansYears(raw.map((v) => String(v ?? '').slice(0, 10)));
    const labels = raw.map((v) => (isDate && typeof v === 'string' && /^\d{4}-\d{2}-\d{2}/.test(v) ? chartDateLabel(v.slice(0, 10), locale, withYear) : formatValue(v, locale)));
    const series = resolved.ys.map((y, i) => ({ label: columns[y].name, data: rows.slice(0, 500).map((r) => toNumber(r[y])), colorIndex: i }));
    return (
      <div className="bi-chart" data-testid="bi-chart" data-kind={resolved.type}>
        <Chart
          series={series}
          labels={labels}
          kind={resolved.type}
          height={compact ? 200 : 280}
          summary={t('chartSummary', { series: series.map((s) => s.label).join(', '), points: String(labels.length) })}
          extras={{ format: (v) => formatValue(v, locale), hideLegend: series.length === 1 }}
        />
      </div>
    );
  }

  if (resolved.type === 'pie') return <Pie columns={columns} rows={rows} x={resolved.x} y={resolved.ys[0]} />;
  if (resolved.type === 'funnel') return <Funnel columns={columns} rows={rows} x={resolved.x} y={resolved.ys[0]} />;
  return <ResultTable result={result} compact={compact} title={title} server={server} />;
}

function Pie({ columns, rows, x, y }: { columns: BiResult['columns']; rows: unknown[][]; x: number; y: number }) {
  const t = useTranslations('bi.result');
  const locale = useLocale();
  const items = rows.map((r) => ({ label: formatValue(r[x], locale, columns[x]?.type) || '—', value: Math.max(0, toNumber(r[y])) })).sort((a, b) => b.value - a.value);
  const top = items.slice(0, 6);
  const rest = items.slice(6).reduce((s, i) => s + i.value, 0);
  if (rest > 0) top.push({ label: t('other'), value: rest });
  const total = top.reduce((s, i) => s + i.value, 0) || 1;
  let acc = 0;
  const R = 70;
  const C = 2 * Math.PI * R;
  return (
    <figure className="bi-pie" aria-label={t('pieSummary', { name: columns[y]?.name ?? '' })}>
      <svg viewBox="0 0 180 180" width="180" height="180" role="img" aria-hidden="true">
        {top.map((it, i) => {
          const len = (it.value / total) * C;
          const el = <circle key={i} r={R} cx="90" cy="90" fill="none" strokeWidth="26" className={`bi-s${i % 6}`} strokeDasharray={`${len} ${C - len}`} strokeDashoffset={-acc} transform="rotate(-90 90 90)" />;
          acc += len;
          return el;
        })}
      </svg>
      <figcaption>
        <ul className="bi-legend">
          {top.map((it, i) => (
            <li key={i}>
              <span className={`bi-swatch bi-bg${i % 6}`} aria-hidden="true" />
              <span className="bi-legend-label">{it.label}</span>
              <span className="bi-legend-value">
                {formatValue(it.value, locale)} · {Math.round((it.value / total) * 100)}%
              </span>
            </li>
          ))}
        </ul>
      </figcaption>
    </figure>
  );
}

function Funnel({ columns, rows, x, y }: { columns: BiResult['columns']; rows: unknown[][]; x: number; y: number }) {
  const locale = useLocale();
  const steps = rows.slice(0, 12).map((r) => ({ label: formatValue(r[x], locale, columns[x]?.type) || '—', value: toNumber(r[y]) }));
  const first = steps[0]?.value || 1;
  return (
    <ol className="bi-funnel" data-testid="bi-funnel">
      {steps.map((s, i) => {
        const pct = Math.max(0, Math.min(100, (s.value / first) * 100));
        return (
          <li key={i} className="bi-funnel-step">
            <div className="bi-funnel-head">
              <span>{s.label}</span>
              <span className="bi-funnel-num">
                {formatValue(s.value, locale)} · {Math.round(pct)}%
              </span>
            </div>
            <div className="bi-funnel-track">
              <span className="bi-funnel-bar" style={{ width: `${pct}%` }} />
            </div>
          </li>
        );
      })}
    </ol>
  );
}

export function ResultTable({ result, compact, title, server }: { result: BiResult; compact?: boolean; title?: string; server?: ServerExport }) {
  const t = useTranslations('bi.result');
  const locale = useLocale();
  const [page, setPage] = useState(0);
  const pages = Math.max(1, Math.ceil(result.rows.length / PAGE));
  const rows = result.rows.slice(page * PAGE, page * PAGE + PAGE);
  return (
    <div className="bi-table-block">
      <div className={`bi-table-wrap${compact ? ' compact' : ''}`} tabIndex={0} aria-label={t('tableLabel')}>
        <table className="table bi-table" data-testid="bi-table">
          <thead>
            <tr>
              {result.columns.map((c, i) => (
                <th key={i} scope="col" className={c.type === 'number' ? 'num' : undefined}>
                  {c.name}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={i}>
                {r.map((v, j) => (
                  <td key={j} className={result.columns[j]?.type === 'number' ? 'num' : undefined}>
                    {formatValue(v, locale, result.columns[j]?.type)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!compact && (
        <div className="bi-table-foot">
          <span className="bi-muted">
            {result.truncated ? t('rowsTruncated', { n: String(result.rows.length) }) : t('rows', { n: String(result.rows.length) })}
          </span>
          {pages > 1 && (
            <span className="bi-pager">
              <button type="button" className="btn btn-sm btn-ghost" onClick={() => setPage((p) => Math.max(0, p - 1))} disabled={page === 0} aria-label={t('prev')}>
                ‹
              </button>
              <span className="bi-muted">{t('page', { n: String(page + 1), total: String(pages) })}</span>
              <button type="button" className="btn btn-sm btn-ghost" onClick={() => setPage((p) => Math.min(pages - 1, p + 1))} disabled={page >= pages - 1} aria-label={t('next')}>
                ›
              </button>
            </span>
          )}
          <DownloadButtons result={result} name={title} server={server} />
        </div>
      )}
    </div>
  );
}
