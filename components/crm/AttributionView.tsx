'use client';

import { useTranslations } from 'next-intl';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useCrmOptions } from './CrmViewer';
import { formatMoney } from '@/lib/crm-money';
import { formatNumber } from '@/lib/utils';
import type { ReportRangeLabel } from '@/lib/crm-reports';
import {
  ATTRIBUTION_DIMENSIONS,
  ATTRIBUTION_MODELS,
  ATTRIBUTION_TYPES,
  sortRows,
  type AttributionModel,
  type AttributionReport,
  type AttributionRow,
} from '@/lib/crm-attribution-model';

const RANGES: ReportRangeLabel[] = ['7d', '30d', '90d', 'quarter', '12m'];

/** Crédito fraccionario: un decimal cuando no es entero (lineal, en U, decaimiento). */
function credit(n: number, locale: string): string {
  const r = Math.round(n * 10) / 10;
  return new Intl.NumberFormat(locale, { maximumFractionDigits: Number.isInteger(r) ? 0 : 1 }).format(r);
}

export default function AttributionView({
  report,
  model,
  range,
  from,
  to,
  locale,
  baseCurrency,
}: {
  report: AttributionReport;
  model: AttributionModel;
  range: ReportRangeLabel;
  from: string;
  to: string;
  locale: string;
  baseCurrency: string;
}) {
  const t = useTranslations('crm');
  const crmOpts = useCrmOptions();
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  function set(param: string, value: string) {
    const params = new URLSearchParams(searchParams.toString());
    params.set(param, value);
    router.push(`${pathname}?${params.toString()}`);
  }

  const money = report.type !== 'contact';
  const byValue = report.type === 'revenue';
  const rows = sortRows(report.rows, model, byValue);
  const metric = (r: AttributionRow) => (byValue ? r.value[model] : r.credit[model]);
  const max = Math.max(...rows.map(metric), 0) || 1;
  const total = byValue ? report.totalValue : report.conversions;

  const labelOf = (r: AttributionRow): string => {
    if (report.dimension === 'channel') {
      return r.key === 'direct' ? t('attribution.channelDirect') : crmOpts.label('source', r.key) || r.key;
    }
    if (report.dimension === 'campaign') return r.key || t('attribution.noCampaign');
    return r.key ? r.label || t('attribution.deletedForm') : t('attribution.noForm');
  };
  const show = (r: AttributionRow, m: AttributionModel) =>
    byValue ? formatMoney(r.value[m], baseCurrency, locale) : credit(r.credit[m], locale);

  return (
    <div className="reports attribution" data-testid="attribution-report" data-type={report.type} data-model={model}>
      <div className="report-type-tabs" role="tablist" aria-label={t('attribution.typeLabel')}>
        {ATTRIBUTION_TYPES.map((type) => (
          <button
            key={type}
            type="button"
            role="tab"
            aria-selected={type === report.type}
            className={`report-type-tab${type === report.type ? ' active' : ''}`}
            data-testid={`attribution-type-${type}`}
            onClick={() => set('type', type)}
          >
            {t(`attribution.types.${type}`)}
          </button>
        ))}
      </div>
      <p className="muted attribution-desc">{t(`attribution.typeDesc.${report.type}`)}</p>

      <div className="report-controls">
        <div className="report-tabs" data-testid="attribution-range">
          {RANGES.map((r) => (
            <button
              key={r}
              type="button"
              className={`report-tab${r === range ? ' active' : ''}`}
              aria-pressed={r === range}
              onClick={() => set('range', r)}
            >
              {r === 'quarter' ? t('reportBuilder.buckets.quarter') : r}
            </button>
          ))}
        </div>
      </div>

      <div className="report-filters">
        <label className="report-filter">
          <span>{t('attribution.model')}</span>
          <select
            className="filter-select"
            value={model}
            data-testid="attribution-model"
            onChange={(e) => set('model', e.target.value)}
          >
            {ATTRIBUTION_MODELS.map((m) => (
              <option key={m} value={m}>
                {t(`attribution.models.${m}`)}
              </option>
            ))}
          </select>
        </label>
        <label className="report-filter">
          <span>{t('attribution.dimension')}</span>
          <select
            className="filter-select"
            value={report.dimension}
            data-testid="attribution-dimension"
            onChange={(e) => set('by', e.target.value)}
          >
            {ATTRIBUTION_DIMENSIONS.map((d) => (
              <option key={d} value={d}>
                {t(`attribution.dimensions.${d}`)}
              </option>
            ))}
          </select>
        </label>
      </div>
      <p className="muted attribution-model-desc">{t(`attribution.modelDesc.${model}`)}</p>

      <div className="stat-cards attribution-kpis">
        <div className="panel stat-card" data-testid="attribution-conversions">
          <span className="stat-num">{formatNumber(report.conversions, locale)}</span>
          <span className="stat-label">{t(`attribution.conversions.${report.type}`)}</span>
        </div>
        {money && (
          <div className="panel stat-card">
            <span className="stat-num">{formatMoney(report.totalValue, baseCurrency, locale)}</span>
            <span className="stat-label">{t(report.type === 'revenue' ? 'attribution.totalRevenue' : 'attribution.totalAmount')}</span>
          </div>
        )}
        <div className="panel stat-card" data-testid="attribution-tracked">
          <span className="stat-num">
            {report.conversions ? `${Math.round((report.tracked / report.conversions) * 100)}%` : '—'}
          </span>
          <span className="stat-label">{t('attribution.trackedShare')}</span>
        </div>
      </div>

      <section className="panel">
        <div className="panel-head">
          <p className="section-label">
            {t(`attribution.dimensions.${report.dimension}`)} · {t(`attribution.models.${model}`)}
          </p>
          <span className="muted panel-more">
            {from} – {to}
          </span>
        </div>
        {rows.length === 0 ? (
          <p className="muted breakdown-empty" data-testid="attribution-empty">
            {t('attribution.empty')}
          </p>
        ) : (
          <>
            <div className="breakdown">
              {rows.map((r) => (
                <div className="breakdown-row" key={r.key || '∅'} data-testid="attribution-row" data-key={r.key}>
                  <span className="breakdown-name" title={labelOf(r)}>
                    {labelOf(r)}
                  </span>
                  <span className="breakdown-track">
                    <span className="breakdown-bar" style={{ width: `${Math.max((metric(r) / max) * 100, 2)}%` }} />
                  </span>
                  <span className="breakdown-count mono" data-testid="attribution-credit">
                    {show(r, model)}
                  </span>
                </div>
              ))}
            </div>

            <p className="section-label attribution-compare-label" id="attribution-compare-label">
              {t('attribution.compare')}
            </p>
            <div className="attribution-compare">
              <table className="table" data-testid="attribution-compare" aria-labelledby="attribution-compare-label">
                <thead>
                  <tr>
                    <th scope="col">{t(`attribution.dimensions.${report.dimension}`)}</th>
                    {ATTRIBUTION_MODELS.map((m) => (
                      <th key={m} scope="col" className={`th-num${m === model ? ' is-current' : ''}`}>
                        {t(`attribution.modelsShort.${m}`)}
                      </th>
                    ))}
                    <th scope="col" className="th-num">
                      {t('attribution.share')}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.key || '∅'}>
                      <th scope="row">{labelOf(r)}</th>
                      {ATTRIBUTION_MODELS.map((m) => (
                        <td key={m} className={`mono td-num${m === model ? ' is-current' : ''}`}>
                          {show(r, m)}
                        </td>
                      ))}
                      <td className="mono td-num">{total ? `${Math.round((metric(r) / total) * 100)}%` : '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
        {report.truncated && <p className="muted attribution-note">{t('attribution.truncated')}</p>}
        <p className="muted attribution-note">{t('attribution.howItWorks')}</p>
      </section>
    </div>
  );
}
