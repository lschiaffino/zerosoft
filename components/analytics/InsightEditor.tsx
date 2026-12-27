'use client';

import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { Link, useRouter } from '@/i18n/navigation';
import PageHeader from '@/components/ui/PageHeader';
import TitleInput from '@/components/ui/TitleInput';
import type {
  FunnelQuery,
  InsightDto,
  InsightKind,
  InsightQuery,
  InsightResult,
  PathsQuery,
  LifecycleQuery,
  RetentionQuery,
  SqlQuery,
  StickinessQuery,
  TrendsQuery,
} from '@/lib/analytics/types';
import { FUNNEL_ATTRIBUTIONS, FUNNEL_DISPLAYS, FUNNEL_ORDERS, FUNNEL_WINDOW_UNITS, PROPERTY_MATHS, RETENTION_TYPES, SERIES_MATHS, shareableQuery, TREND_DISPLAYS, TREND_UNITS, type FunnelWindowUnit, type TrendBreakdown, type InsightQuery as AnyQuery, type SeriesMath } from '@/lib/analytics/types';
import { withInternalDefault } from '@/lib/analytics/insight-defaults';
import { downloadPng } from './insight-png';
import { AlertsPanel, CorrelationPanel, ShareDialog, downloadCsv } from './InsightPanels';
import { SubscribeDialog } from './Subscriptions';
import { ApiError, apiErrorText, api, notifyChanged, runQuery } from './client';
import { EventInput, FilterList, cleanFilters, useProjectMeta, type ProjectMeta } from './Filters';
import InsightResultView from './InsightResultView';
import NameDialog from './NameDialog';
import { InsightDashboardLinks, InsightDashboardsDialog, type InsightDashboardRef } from './InsightDashboards';
import { DateRangePicker } from './RangeSelect';

const DEFAULTS: { trends: TrendsQuery; funnel: FunnelQuery; retention: RetentionQuery; paths: PathsQuery; sql: SqlQuery; stickiness: StickinessQuery; lifecycle: LifecycleQuery } = {
  trends: {
    kind: 'trends',
    series: [{ event: '$pageview', math: 'total', filters: [] }],
    interval: 'day',
    dateRange: { from: '-7d' },
    breakdown: null,
    compare: false,
    filters: [],
    cohortId: null,
    display: 'line',
    formula: null,
    excludeInternal: false,
  },
  funnel: {
    kind: 'funnel',
    steps: [
      { event: '$pageview', filters: [] },
      { event: '$autocapture', filters: [] },
    ],
    windowDays: 14,
    dateRange: { from: '-30d' },
    filters: [],
    cohortId: null,
    groupType: null,
    excludeInternal: false,
  },
  retention: { kind: 'retention', startEvent: '$pageview', returnEvent: '$pageview', period: 'week', periods: 8, filters: [], cohortId: null, excludeInternal: false },
  paths: { kind: 'paths', dateRange: { from: '-7d' }, startPath: null, endPath: null, steps: 4, source: 'pageviews', collapseIds: false },
  stickiness: { kind: 'stickiness', series: [{ event: '$pageview', filters: [] }], interval: 'day', dateRange: { from: '-30d' }, filters: [], cohortId: null, excludeInternal: false },
  lifecycle: { kind: 'lifecycle', event: '$pageview', eventFilters: [], interval: 'day', dateRange: { from: '-30d' }, filters: [], cohortId: null, excludeInternal: false },
  sql: { kind: 'sql', sql: "SELECT event, count() AS n FROM events WHERE timestamp > (strftime('%s','now') - 7*86400) * 1000 GROUP BY event ORDER BY n DESC" },
};

/** Lo que se manda: filtros sin clave vacía. */
function clean(q: InsightQuery): InsightQuery {
  switch (q.kind) {
    case 'trends':
      return {
        ...q,
        filters: cleanFilters(q.filters),
        series: q.series.map((s) => ({ ...s, event: s.event.trim() || '*', orEvents: (s.orEvents ?? []).map((e) => e.trim()).filter(Boolean), filters: cleanFilters(s.filters) })),
        breakdown: q.breakdown && q.breakdown.key.trim() ? { ...q.breakdown, key: q.breakdown.key.trim(), groupType: q.breakdown.groupType?.trim() || undefined } : null,
        breakdownsMore: (q.breakdownsMore ?? []).filter((b) => b.key.trim()),
        options: q.options ? { ...q.options, goalLines: (q.options.goalLines ?? []).filter((g) => Number.isFinite(g.value)) } : null,
      };
    case 'funnel':
      return {
        ...q,
        filters: cleanFilters(q.filters),
        steps: q.steps.map((s) => ({ ...s, event: s.event.trim() || '*', orEvents: (s.orEvents ?? []).map((e) => e.trim()).filter(Boolean), filters: cleanFilters(s.filters) })),
        exclusions: (q.exclusions ?? []).filter((x) => x.event.trim()).map((x) => ({ ...x, event: x.event.trim(), filters: cleanFilters(x.filters) })),
        breakdown: q.breakdown && q.breakdown.key.trim() ? { ...q.breakdown, key: q.breakdown.key.trim() } : null,
      };
    case 'retention':
      return { ...q, filters: cleanFilters(q.filters), startEvent: q.startEvent.trim() || '$pageview', returnEvent: q.returnEvent.trim() || '$pageview' };
    case 'stickiness':
      return { ...q, filters: cleanFilters(q.filters), series: q.series.map((s) => ({ ...s, event: s.event.trim() || '*', filters: cleanFilters(s.filters) })) };
    case 'lifecycle':
      return { ...q, filters: cleanFilters(q.filters), eventFilters: cleanFilters(q.eventFilters), event: q.event.trim() || '$pageview' };
    default:
      return q;
  }
}

function CohortSelect({
  value,
  negate,
  onChange,
  cohorts,
}: {
  value: string | null | undefined;
  negate?: boolean | null;
  onChange: (v: { cohortId: string | null; cohortNegate: boolean }) => void;
  cohorts: Array<{ id: string; name: string }>;
}) {
  const t = useTranslations('analytics.editor');
  const not = Boolean(value && negate);
  const labelId = useId();
  return (
    <div className="ui-field an-inline-field">
      <span className="label" id={labelId}>
        {t('cohort')}
      </span>
      <div className="an-cohort-row">
        {value && (
          <select
            className="select an-cohort-op"
            data-testid="an-cohort-op"
            aria-label={t('cohortOperator')}
            value={not ? 'not_in' : 'in'}
            onChange={(e) => onChange({ cohortId: value, cohortNegate: e.target.value === 'not_in' })}
          >
            <option value="in">{t('cohortIn')}</option>
            <option value="not_in">{t('cohortNotIn')}</option>
          </select>
        )}
        <select
          className="select"
          data-testid="an-cohort"
          aria-labelledby={labelId}
          value={value ?? ''}
          disabled={!cohorts.length}
          onChange={(e) => onChange({ cohortId: e.target.value || null, cohortNegate: e.target.value ? not : false })}
        >
          <option value="">{cohorts.length ? t('everyone') : t('noCohorts')}</option>
          {cohorts.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
      </div>
    </div>
  );
}

/** Excluir gente interna: si el proyecto no definió quién es, se ve apagado y dice dónde se define. */
function InternalToggle({ value, onChange, available }: { value: boolean; onChange: (v: boolean) => void; available: boolean }) {
  const t = useTranslations('analytics.editor');
  return (
    <div className="an-form-tight">
      <label className="ui-check">
        <input type="checkbox" data-testid="an-exclude-internal" checked={value && available} disabled={!available} onChange={(e) => onChange(e.target.checked)} /> {t('excludeInternal')}
      </label>
      {!available && (
        <span className="ui-help">
          {t('excludeInternalOff')}{' '}
          <Link href="/app/pulse/settings#an-internal" className="an-link">
            {t('settingsLink')}
          </Link>
        </span>
      )}
    </div>
  );
}

/** Una apertura: propiedad de evento, de persona o de grupo; si es numérica, en rangos. */
function BreakdownRow({ value, onChange, meta }: { value: TrendBreakdown | null; onChange: (v: TrendBreakdown | null) => void; meta: ProjectMeta }) {
  const t = useTranslations('analytics.editor');
  void meta;
  const type = value?.type ?? 'event';
  const set = (patch: Partial<TrendBreakdown>) => onChange({ key: value?.key ?? '', type, ...value, ...patch });
  return (
    <div className="an-row an-wrap">
      <span className="label">{t('breakdown')}</span>
      <select className="select" aria-label={t('breakdownType')} value={type} onChange={(e) => set({ type: e.target.value as TrendBreakdown['type'] })}>
        <option value="event">{t('eventProperty')}</option>
        <option value="person">{t('personProperty')}</option>
        <option value="group">{t('groupProperty')}</option>
      </select>
      {type === 'group' && <input className="input an-filter-key" aria-label={t('groupType')} placeholder={t('groupTypePlaceholder')} value={value?.groupType ?? ''} maxLength={100} onChange={(e) => set({ groupType: e.target.value || undefined })} />}
      <input
        className="input an-filter-key"
        aria-label={t('breakdownKey')}
        placeholder={t('breakdownPlaceholder')}
        value={value?.key ?? ''}
        list="an-breakdown-keys"
        onChange={(e) => (e.target.value ? set({ key: e.target.value }) : onChange(null))}
      />
      {value?.key && (
        <label className="ui-check">
          <input type="checkbox" checked={Boolean(value.bins)} onChange={(e) => set({ bins: e.target.checked ? 5 : null })} /> {t('breakdownBins')}
        </label>
      )}
      {value?.bins && <input className="input an-num-input" type="number" min={2} max={50} aria-label={t('breakdownBinCount')} value={value.bins} onChange={(e) => set({ bins: Math.min(50, Math.max(2, Number(e.target.value) || 2)) })} />}
    </div>
  );
}

function TrendsForm({ q, set, meta, cohorts, internal }: { q: TrendsQuery; set: (q: TrendsQuery) => void; meta: ProjectMeta; cohorts: Array<{ id: string; name: string }>; internal: boolean }) {
  const t = useTranslations('analytics.editor');
  const letters = 'ABCDE';
  return (
    <div className="an-form">
      {q.series.map((s, i) => (
        <fieldset key={i} className="an-series">
          <legend className="an-series-legend">
            <span className={`an-s${i % 6}`}>
              <i className="an-swatch" aria-hidden="true" />
            </span>{' '}
            {t('seriesN', { n: letters[i] })}
          </legend>
          <div className="an-row">
            <EventInput value={s.event} onChange={(event) => set({ ...q, series: q.series.map((x, j) => (j === i ? { ...x, event } : x)) })} meta={meta} label={t('event')} />
            <select
              className="select"
              aria-label={t('math')}
              value={s.math}
              onChange={(e) => set({ ...q, series: q.series.map((x, j) => (j === i ? { ...x, math: e.target.value as SeriesMath } : x)) })}
            >
              {SERIES_MATHS.map((m) => (
                <option key={m} value={m}>
                  {t(`maths.${m}`)}
                </option>
              ))}
            </select>
            {q.series.length < 5 && (
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => set({ ...q, series: [...q.series.slice(0, i + 1), { ...s, filters: [...s.filters] }, ...q.series.slice(i + 1)] })}>
                {t('duplicateSeries')}
              </button>
            )}
            {q.series.length > 1 && (
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => set({ ...q, series: q.series.filter((_, j) => j !== i) })}>
                {t('removeSeries')}
              </button>
            )}
          </div>
          {(s.orEvents ?? []).map((ev, k) => (
            <div key={k} className="an-row">
              <span className="an-muted an-small">{t('orWord')}</span>
              <EventInput value={ev} onChange={(event) => set({ ...q, series: q.series.map((x, j) => (j === i ? { ...x, orEvents: (x.orEvents ?? []).map((y, m) => (m === k ? event : y)) } : x)) })} meta={meta} label={t('orSeriesEvent', { n: letters[i] })} />
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => set({ ...q, series: q.series.map((x, j) => (j === i ? { ...x, orEvents: (x.orEvents ?? []).filter((_, m) => m !== k) } : x)) })}>
                {t('removeOr')}
              </button>
            </div>
          ))}
          <div className="an-row an-wrap">
            {(s.orEvents ?? []).length < 4 && (
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => set({ ...q, series: q.series.map((x, j) => (j === i ? { ...x, orEvents: [...(x.orEvents ?? []), '$pageview'] } : x)) })}>
                + {t('addOr')}
              </button>
            )}
            <select className="select" aria-label={t('firstSeriesLabel', { n: letters[i] })} value={s.first ?? ''} onChange={(e) => set({ ...q, series: q.series.map((x, j) => (j === i ? { ...x, first: (e.target.value || null) as 'ever' | 'matching' | null } : x)) })}>
              <option value="">{t('firstAny')}</option>
              <option value="ever">{t('firstEver')}</option>
              <option value="matching">{t('firstMatching')}</option>
            </select>
          </div>
          {PROPERTY_MATHS.includes(s.math) && (
            <input
              className="input"
              aria-label={t('mathProperty')}
              placeholder={t('mathProperty')}
              list="an-breakdown-keys"
              required
              value={s.mathProperty ?? ''}
              onChange={(e) => set({ ...q, series: q.series.map((x, j) => (j === i ? { ...x, mathProperty: e.target.value || undefined } : x)) })}
            />
          )}
          {s.math === 'unique_group' && (
            <input
              className="input"
              aria-label={t('groupType')}
              placeholder={t('groupTypePlaceholder')}
              value={s.groupType ?? ''}
              onChange={(e) => set({ ...q, series: q.series.map((x, j) => (j === i ? { ...x, groupType: e.target.value || undefined } : x)) })}
            />
          )}
          <FilterList filters={s.filters} onChange={(filters) => set({ ...q, series: q.series.map((x, j) => (j === i ? { ...x, filters } : x)) })} meta={meta} />
        </fieldset>
      ))}
      {q.series.length < 5 && (
        <button type="button" className="btn btn-sm" onClick={() => set({ ...q, series: [...q.series, { event: '$pageview', math: 'total', filters: [] }] })}>
          + {t('addSeries')}
        </button>
      )}
      <div className="an-row an-wrap">
        <DateRangePicker value={q.dateRange} onChange={(dateRange) => set({ ...q, dateRange })} />
        <select className="select" aria-label={t('interval')} value={q.interval} onChange={(e) => set({ ...q, interval: e.target.value as TrendsQuery['interval'] })}>
          {(['hour', 'day', 'week', 'month'] as const).map((iv) => (
            <option key={iv} value={iv}>
              {t(`intervals.${iv}`)}
            </option>
          ))}
        </select>
        <select className="select" aria-label={t('display')} value={q.display} onChange={(e) => set({ ...q, display: e.target.value as TrendsQuery['display'] })}>
          {TREND_DISPLAYS.map((d) => (
            <option key={d} value={d}>
              {t(`displays.${d}`)}
            </option>
          ))}
        </select>
        <label className="ui-check">
          <input type="checkbox" checked={q.compare} onChange={(e) => set({ ...q, compare: e.target.checked })} /> {t('compare')}
        </label>
      </div>
      <label className="ui-field">
        <span className="label">{t('formula')}</span>
        <input
          className="input an-mono"
          placeholder="A / B * 100"
          value={q.formula ?? ''}
          maxLength={200}
          disabled={Boolean(q.breakdown)}
          onChange={(e) => set({ ...q, formula: e.target.value || null })}
          spellCheck={false}
        />
        <span className="ui-help">{q.breakdown ? t('formulaOff') : t('formulaHelp')}</span>
      </label>
      <BreakdownRow value={q.breakdown ?? null} onChange={(breakdown) => set({ ...q, breakdown, breakdownsMore: breakdown ? q.breakdownsMore : [], breakdownLimit: undefined })} meta={meta} />
      {(q.breakdownsMore ?? []).map((b, i) => (
        <BreakdownRow
          key={i}
          value={b}
          meta={meta}
          onChange={(v) => set({ ...q, breakdownsMore: v ? (q.breakdownsMore ?? []).map((x, j) => (j === i ? v : x)) : (q.breakdownsMore ?? []).filter((_, j) => j !== i), breakdownLimit: undefined })}
        />
      ))}
      <div className="an-row an-wrap">
        {q.breakdown?.key && (q.breakdownsMore ?? []).length < 2 && (
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => set({ ...q, breakdownsMore: [...(q.breakdownsMore ?? []), { key: '$os', type: 'event' }] })}>
            + {t('addBreakdown')}
          </button>
        )}
        {cohorts.length > 0 && (
          <label className="ui-field an-inline-field">
            <span className="label">{t('breakdownByCohort')}</span>
            <select
              className="select"
              value=""
              disabled={(q.breakdownCohorts ?? []).length >= 5}
              onChange={(e) => e.target.value && set({ ...q, breakdown: null, breakdownsMore: [], breakdownCohorts: [...new Set([...(q.breakdownCohorts ?? []), e.target.value])] })}
            >
              <option value="">{t('chooseCohort')}</option>
              {cohorts.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </label>
        )}
        {(q.breakdownCohorts ?? []).map((id) => (
          <button key={id} type="button" className="btn btn-ghost btn-sm" aria-label={t('removeCohortBreakdown', { name: cohorts.find((c) => c.id === id)?.name ?? id })} onClick={() => set({ ...q, breakdownCohorts: (q.breakdownCohorts ?? []).filter((x) => x !== id) })}>
            {cohorts.find((c) => c.id === id)?.name ?? id} ×
          </button>
        ))}
      </div>
      <datalist id="an-breakdown-keys">
        {['$pathname', '$browser', '$os', '$device_type', '$geoip_country_code', '$referring_domain', 'utm_source', '$el_text', ...meta.eventProperties, ...meta.personProperties].map((k, i) => (
          <option key={`${k}-${i}`} value={k} />
        ))}
      </datalist>
      <TrendOptionsForm q={q} set={set} />
      <details className="an-more">
        <summary>{t('globalFilters')}</summary>
        <FilterList filters={q.filters} onChange={(filters) => set({ ...q, filters })} meta={meta} />
        <CohortSelect value={q.cohortId} negate={q.cohortNegate} onChange={(c) => set({ ...q, ...c })} cohorts={cohorts} />
      </details>
      <InternalToggle value={Boolean(q.excludeInternal)} onChange={(excludeInternal) => set({ ...q, excludeInternal })} available={internal} />
    </div>
  );
}

/** Opciones del gráfico: suavizado, ejes, unidades, líneas de meta. */
function TrendOptionsForm({ q, set }: { q: TrendsQuery; set: (q: TrendsQuery) => void }) {
  const t = useTranslations('analytics.editor');
  const o = q.options ?? {};
  const patch = (p: Partial<NonNullable<TrendsQuery['options']>>) => set({ ...q, options: { ...o, ...p } });
  const num = (v: string) => (v.trim() === '' || !Number.isFinite(Number(v)) ? null : Number(v));
  const goals = o.goalLines ?? [];
  const daily = q.interval === 'day';
  return (
    <details className="an-more" data-testid="an-chart-options">
      <summary>{t('chartOptions')}</summary>
      <div className="an-row an-wrap">
        <label className="ui-field an-inline-field">
          <span className="label">{t('smoothing')}</span>
          <select className="select" disabled={!daily} value={daily ? (o.smoothing ?? 0) : 0} onChange={(e) => patch({ smoothing: Number(e.target.value) as 0 | 7 | 28 })}>
            <option value={0}>{t('smoothingNone')}</option>
            <option value={7}>{t('smoothingN', { n: 7 })}</option>
            <option value={28}>{t('smoothingN', { n: 28 })}</option>
          </select>
        </label>
        <label className="ui-check">
          <input type="checkbox" disabled={!daily} checked={daily && Boolean(o.hideWeekends)} onChange={(e) => patch({ hideWeekends: e.target.checked })} /> {t('hideWeekends')}
        </label>
      </div>
      {!daily && <p className="ui-help">{t('dailyOnly')}</p>}
      <div className="an-row an-wrap">
        <label className="ui-field an-inline-field">
          <span className="label">{t('unit')}</span>
          <select className="select" value={o.unit ?? 'none'} onChange={(e) => patch({ unit: e.target.value as NonNullable<TrendsQuery['options']>['unit'] })}>
            {TREND_UNITS.map((u) => (
              <option key={u} value={u}>
                {t(`units.${u}`)}
              </option>
            ))}
          </select>
        </label>
        {o.unit === 'currency' && (
          <label className="ui-field an-inline-field">
            <span className="label">{t('currency')}</span>
            <input className="input an-num-input" maxLength={3} defaultValue={o.currency ?? 'USD'} onBlur={(e) => /^[A-Za-z]{3}$/.test(e.target.value) && patch({ currency: e.target.value.toUpperCase() })} />
          </label>
        )}
        <label className="ui-field an-inline-field">
          <span className="label">{t('prefix')}</span>
          <input className="input an-num-input" maxLength={12} value={o.prefix ?? ''} onChange={(e) => patch({ prefix: e.target.value })} />
        </label>
        <label className="ui-field an-inline-field">
          <span className="label">{t('suffix')}</span>
          <input className="input an-num-input" maxLength={12} value={o.suffix ?? ''} onChange={(e) => patch({ suffix: e.target.value })} />
        </label>
      </div>
      <div className="an-row an-wrap">
        <label className="ui-field an-inline-field">
          <span className="label">{t('yMin')}</span>
          <input className="input an-num-input" type="number" value={o.yMin ?? ''} onChange={(e) => patch({ yMin: num(e.target.value) })} />
        </label>
        <label className="ui-field an-inline-field">
          <span className="label">{t('yMax')}</span>
          <input className="input an-num-input" type="number" value={o.yMax ?? ''} onChange={(e) => patch({ yMax: num(e.target.value) })} />
        </label>
        <label className="ui-field an-inline-field">
          <span className="label">{t('xLabel')}</span>
          <input className="input" maxLength={60} value={o.xLabel ?? ''} onChange={(e) => patch({ xLabel: e.target.value })} />
        </label>
        <label className="ui-field an-inline-field">
          <span className="label">{t('yLabel')}</span>
          <input className="input" maxLength={60} value={o.yLabel ?? ''} onChange={(e) => patch({ yLabel: e.target.value })} />
        </label>
      </div>
      <div className="an-row an-wrap">
        <label className="ui-check">
          <input type="checkbox" checked={Boolean(o.showValues)} onChange={(e) => patch({ showValues: e.target.checked })} /> {t('showValues')}
        </label>
        <label className="ui-check">
          <input type="checkbox" checked={Boolean(o.hideLegend)} onChange={(e) => patch({ hideLegend: e.target.checked })} /> {t('hideLegend')}
        </label>
      </div>
      {goals.map((g, i) => (
        <div key={i} className="an-row an-wrap">
          <label className="ui-field an-inline-field">
            <span className="label">{t('goalValue')}</span>
            <input className="input an-num-input" type="number" value={g.value} onChange={(e) => patch({ goalLines: goals.map((x, j) => (j === i ? { ...x, value: Number(e.target.value) } : x)) })} />
          </label>
          <label className="ui-field an-inline-field">
            <span className="label">{t('goalLabel')}</span>
            <input className="input" maxLength={60} value={g.label ?? ''} onChange={(e) => patch({ goalLines: goals.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)) })} />
          </label>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => patch({ goalLines: goals.filter((_, j) => j !== i) })}>
            {t('removeOr')}
          </button>
        </div>
      ))}
      {goals.length < 5 && (
        <button type="button" className="btn btn-sm" onClick={() => patch({ goalLines: [...goals, { value: 100 }] })}>
          + {t('addGoal')}
        </button>
      )}
    </details>
  );
}

function FunnelForm({ q, set, meta, cohorts, internal }: { q: FunnelQuery; set: (q: FunnelQuery) => void; meta: ProjectMeta; cohorts: Array<{ id: string; name: string }>; internal: boolean }) {
  const t = useTranslations('analytics.editor');
  const setStep = (i: number, patch: Partial<FunnelQuery['steps'][number]>) => set({ ...q, steps: q.steps.map((x, j) => (j === i ? { ...x, ...patch } : x)) });
  const order = q.order ?? 'ordered';
  const display = q.display ?? 'steps';
  const win = q.window ?? { value: q.windowDays, unit: 'day' as FunnelWindowUnit };
  const exclusions = q.exclusions ?? [];
  const attribution = q.attribution ?? 'first';
  const stepNames = new Set(q.steps.flatMap((s) => [s.event, ...(s.orEvents ?? [])]));
  const setExclusion = (i: number, patch: Partial<NonNullable<FunnelQuery['exclusions']>[number]>) => set({ ...q, exclusions: exclusions.map((x, j) => (j === i ? { ...x, ...patch } : x)) });
  const countBy = q.bySession ? 'session' : q.groupType != null ? 'group' : 'person';
  return (
    <div className="an-form">
      <ol className="an-steps" role="list">
        {q.steps.map((s, i) => (
          <li key={i} className="an-series">
            <div className="an-row">
              <span className="an-step-n">{i + 1}</span>
              <EventInput value={s.event} onChange={(event) => setStep(i, { event })} meta={meta} label={t('stepN', { n: i + 1 })} />
              {q.steps.length > 2 && (
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => set({ ...q, steps: q.steps.filter((_, j) => j !== i), attributionStep: 0, exclusions: [] })}>
                  {t('removeStep')}
                </button>
              )}
            </div>
            {(s.orEvents ?? []).map((ev, k) => (
              <div key={k} className="an-row">
                <span className="an-muted an-small">{t('orWord')}</span>
                <EventInput value={ev} onChange={(event) => setStep(i, { orEvents: (s.orEvents ?? []).map((x, j) => (j === k ? event : x)) })} meta={meta} label={t('orEvent', { n: i + 1 })} />
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => setStep(i, { orEvents: (s.orEvents ?? []).filter((_, j) => j !== k) })}>
                  {t('removeOr')}
                </button>
              </div>
            ))}
            <div className="an-row an-wrap">
              {(s.orEvents ?? []).length < 4 && (
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => setStep(i, { orEvents: [...(s.orEvents ?? []), '$pageview'] })}>
                  + {t('addOr')}
                </button>
              )}
              <select className="select" aria-label={t('firstLabel', { n: i + 1 })} value={s.first ?? ''} onChange={(e) => setStep(i, { first: (e.target.value || null) as 'ever' | 'matching' | null })}>
                <option value="">{t('firstAny')}</option>
                <option value="ever">{t('firstEver')}</option>
                <option value="matching">{t('firstMatching')}</option>
              </select>
            </div>
            <FilterList filters={s.filters} onChange={(filters) => setStep(i, { filters })} meta={meta} />
          </li>
        ))}
      </ol>
      {q.steps.length < 10 && (
        <button type="button" className="btn btn-sm" onClick={() => set({ ...q, steps: [...q.steps, { event: '$pageview', filters: [] }] })}>
          + {t('addStep')}
        </button>
      )}
      <div className="an-row an-wrap">
        <DateRangePicker value={q.dateRange} onChange={(dateRange) => set({ ...q, dateRange })} />
        <label className="ui-field an-inline-field">
          <span className="label">{t('graph')}</span>
          <select className="select" value={display} onChange={(e) => set({ ...q, display: e.target.value as typeof display })}>
            {FUNNEL_DISPLAYS.map((d) => (
              <option key={d} value={d}>
                {t(`funnelDisplays.${d}`)}
              </option>
            ))}
          </select>
        </label>
        {display === 'trends' && (
          <select className="select" aria-label={t('interval')} value={q.interval ?? 'day'} onChange={(e) => set({ ...q, interval: e.target.value as FunnelQuery['interval'] })}>
            {(['hour', 'day', 'week', 'month'] as const).map((iv) => (
              <option key={iv} value={iv}>
                {t(`intervals.${iv}`)}
              </option>
            ))}
          </select>
        )}
        <label className="ui-field an-inline-field">
          <span className="label">{t('stepOrder')}</span>
          <select className="select" value={order} onChange={(e) => set({ ...q, order: e.target.value as typeof order })}>
            {FUNNEL_ORDERS.map((o) => (
              <option key={o} value={o}>
                {t(`funnelOrders.${o}`)}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className="an-row an-wrap">
        <label className="ui-field an-inline-field">
          <span className="label">{t('windowValue')}</span>
          <input
            className="input an-num-input"
            type="number"
            min={1}
            max={10000}
            value={win.value}
            onChange={(e) => set({ ...q, window: { unit: win.unit, value: Math.min(10000, Math.max(1, Number(e.target.value) || 1)) } })}
          />
        </label>
        <select className="select" aria-label={t('windowUnit')} value={win.unit} onChange={(e) => set({ ...q, window: { value: win.value, unit: e.target.value as FunnelWindowUnit } })}>
          {FUNNEL_WINDOW_UNITS.map((u) => (
            <option key={u} value={u}>
              {t(`windowUnits.${u}`)}
            </option>
          ))}
        </select>
        <label className="ui-field an-inline-field">
          <span className="label">{t('countBy')}</span>
          <select
            className="select"
            value={countBy}
            onChange={(e) => {
              const v = e.target.value;
              set({ ...q, bySession: v === 'session', groupType: v === 'group' ? (q.groupType ?? '') : null });
            }}
          >
            <option value="person">{t('countPeople')}</option>
            <option value="session">{t('countSessions')}</option>
            <option value="group">{t('countGroups')}</option>
          </select>
        </label>
        {countBy === 'group' && (
          <input
            className="input an-filter-key"
            aria-label={t('groupType')}
            placeholder={t('groupTypePlaceholder')}
            value={q.groupType ?? ''}
            maxLength={100}
            onChange={(e) => set({ ...q, groupType: e.target.value })}
          />
        )}
      </div>
      <div className="an-row an-wrap">
        <span className="label">{t('breakdown')}</span>
        <select
          className="select"
          aria-label={t('breakdownType')}
          value={q.breakdown?.type ?? 'event'}
          onChange={(e) => set({ ...q, breakdown: { key: q.breakdown?.key ?? '', type: e.target.value as 'event' | 'person' } })}
        >
          <option value="event">{t('eventProperty')}</option>
          <option value="person">{t('personProperty')}</option>
        </select>
        <input
          className="input an-filter-key"
          aria-label={t('breakdownKey')}
          placeholder={t('breakdownPlaceholder')}
          value={q.breakdown?.key ?? ''}
          list="an-breakdown-keys"
          onChange={(e) => set({ ...q, breakdown: e.target.value ? { key: e.target.value, type: q.breakdown?.type ?? 'event' } : null })}
        />
        <datalist id="an-breakdown-keys">
          {['$pathname', '$browser', '$os', '$device_type', '$geoip_country_code', '$referring_domain', 'utm_source', ...(q.breakdown?.type === 'person' ? meta.personProperties : meta.eventProperties)].map((k) => (
            <option key={k} value={k} />
          ))}
        </datalist>
        {q.breakdown?.key && (
          <>
            <select className="select" aria-label={t('attribution')} value={attribution} onChange={(e) => set({ ...q, attribution: e.target.value as typeof attribution })}>
              {FUNNEL_ATTRIBUTIONS.map((a) => (
                <option key={a} value={a}>
                  {a === 'step' && order === 'unordered' ? t('attributionAnyStep') : t(`attributions.${a}`)}
                </option>
              ))}
            </select>
            {attribution === 'step' && order !== 'unordered' && (
              <select className="select" aria-label={t('attributionStep')} value={Math.min(q.attributionStep ?? 0, q.steps.length - 1)} onChange={(e) => set({ ...q, attributionStep: Number(e.target.value) })}>
                {q.steps.map((_, i) => (
                  <option key={i} value={i}>
                    {t('stepN', { n: i + 1 })}
                  </option>
                ))}
              </select>
            )}
          </>
        )}
      </div>
      <details className="an-more" open={exclusions.length > 0 || undefined}>
        <summary>{t('exclusions')}</summary>
        <p className="ui-help">{order === 'unordered' ? t('exclusionsHelpAny') : t('exclusionsHelp')}</p>
        {exclusions.map((x, i) => (
          <div key={i} className="an-series">
            <div className="an-row an-wrap">
              <EventInput value={x.event} onChange={(event) => setExclusion(i, { event })} meta={meta} label={t('exclusionEvent')} />
              {order !== 'unordered' && (
                <>
                  <select className="select" aria-label={t('exclusionFrom')} value={Math.min(x.fromStep, q.steps.length - 2)} onChange={(e) => { const fromStep = Number(e.target.value); setExclusion(i, { fromStep, toStep: Math.max(x.toStep, fromStep + 1) }); }}>
                    {q.steps.slice(0, -1).map((_, k) => (
                      <option key={k} value={k}>
                        {t('exclusionFromN', { n: k + 1 })}
                      </option>
                    ))}
                  </select>
                  <select className="select" aria-label={t('exclusionTo')} value={Math.min(x.toStep, q.steps.length - 1)} onChange={(e) => setExclusion(i, { toStep: Number(e.target.value) })}>
                    {q.steps.map((_, k) =>
                      k > x.fromStep ? (
                        <option key={k} value={k}>
                          {t('exclusionToN', { n: k + 1 })}
                        </option>
                      ) : null,
                    )}
                  </select>
                </>
              )}
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => set({ ...q, exclusions: exclusions.filter((_, j) => j !== i) })}>
                {t('removeExclusion')}
              </button>
            </div>
            {stepNames.has(x.event) && (
              <p className="ui-help" role="alert">
                {t('exclusionIsStep')}
              </p>
            )}
            <FilterList filters={x.filters} onChange={(filters) => setExclusion(i, { filters })} meta={meta} />
          </div>
        ))}
        {exclusions.length < 5 && (
          <button type="button" className="btn btn-sm" onClick={() => set({ ...q, exclusions: [...exclusions, { event: '', filters: [], fromStep: 0, toStep: q.steps.length - 1 }] })}>
            + {t('addExclusion')}
          </button>
        )}
      </details>
      <details className="an-more">
        <summary>{t('globalFilters')}</summary>
        <FilterList filters={q.filters} onChange={(filters) => set({ ...q, filters })} meta={meta} />
        <CohortSelect value={q.cohortId} negate={q.cohortNegate} onChange={(c) => set({ ...q, ...c })} cohorts={cohorts} />
      </details>
      <InternalToggle value={Boolean(q.excludeInternal)} onChange={(excludeInternal) => set({ ...q, excludeInternal })} available={internal} />
    </div>
  );
}

function RetentionForm({ q, set, meta, cohorts, internal }: { q: RetentionQuery; set: (q: RetentionQuery) => void; meta: ProjectMeta; cohorts: Array<{ id: string; name: string }>; internal: boolean }) {
  const t = useTranslations('analytics.editor');
  return (
    <div className="an-form">
      <div className="an-row an-wrap">
        <label className="ui-field an-inline-field">
          <span className="label">{t('startEvent')}</span>
          <EventInput value={q.startEvent} onChange={(startEvent) => set({ ...q, startEvent })} meta={meta} label={t('startEvent')} />
        </label>
        <label className="ui-field an-inline-field">
          <span className="label">{t('returnEvent')}</span>
          <EventInput value={q.returnEvent} onChange={(returnEvent) => set({ ...q, returnEvent })} meta={meta} label={t('returnEvent')} />
        </label>
      </div>
      <div className="an-row an-wrap">
        <select className="select" aria-label={t('period')} value={q.period} onChange={(e) => set({ ...q, period: e.target.value as RetentionQuery['period'] })}>
          {(['hour', 'day', 'week', 'month'] as const).map((iv) => (
            <option key={iv} value={iv}>
              {t(`intervals.${iv}`)}
            </option>
          ))}
        </select>
        <label className="ui-field an-inline-field">
          <span className="label">{t('periods')}</span>
          <input className="input an-num-input" type="number" min={2} max={24} value={q.periods} onChange={(e) => set({ ...q, periods: Math.min(24, Math.max(2, Number(e.target.value) || 2)) })} />
        </label>
      </div>
      <div className="an-row an-wrap">
        <label className="ui-field an-inline-field">
          <span className="label">{t('retentionType')}</span>
          <select className="select" value={q.type ?? 'first_time'} onChange={(e) => set({ ...q, type: e.target.value as RetentionQuery['type'] })}>
            {RETENTION_TYPES.map((k) => (
              <option key={k} value={k}>
                {t(`retentionTypes.${k}`)}
              </option>
            ))}
          </select>
        </label>
        <label className="ui-field an-inline-field">
          <span className="label">{t('returning')}</span>
          <select className="select" value={q.cumulative ? 'after' : 'on'} onChange={(e) => set({ ...q, cumulative: e.target.value === 'after' })}>
            <option value="on">{t('returningOn')}</option>
            <option value="after">{t('returningAfter')}</option>
          </select>
        </label>
        <label className="ui-field an-inline-field">
          <span className="label">{t('countBy')}</span>
          <select className="select" value={q.groupType != null ? 'group' : 'person'} onChange={(e) => set({ ...q, groupType: e.target.value === 'group' ? (q.groupType ?? '') : null })}>
            <option value="person">{t('countPeople')}</option>
            <option value="group">{t('countGroups')}</option>
          </select>
        </label>
        {q.groupType != null && <input className="input an-filter-key" aria-label={t('groupType')} placeholder={t('groupTypePlaceholder')} value={q.groupType} maxLength={100} onChange={(e) => set({ ...q, groupType: e.target.value })} />}
      </div>
      <div className="an-row an-wrap">
        <span className="label">{t('breakdown')}</span>
        <select className="select" aria-label={t('breakdownType')} value={q.breakdown?.type ?? 'event'} onChange={(e) => set({ ...q, breakdown: { key: q.breakdown?.key ?? '', type: e.target.value as 'event' | 'person' } })}>
          <option value="event">{t('eventProperty')}</option>
          <option value="person">{t('personProperty')}</option>
        </select>
        <input
          className="input an-filter-key"
          aria-label={t('breakdownKey')}
          placeholder={t('breakdownPlaceholder')}
          value={q.breakdown?.key ?? ''}
          list="an-breakdown-keys"
          onChange={(e) => set({ ...q, breakdown: e.target.value ? { key: e.target.value, type: q.breakdown?.type ?? 'event' } : null })}
        />
        <datalist id="an-breakdown-keys">
          {['$pathname', '$browser', '$os', '$device_type', '$geoip_country_code', '$referring_domain', 'utm_source', ...(q.breakdown?.type === 'person' ? meta.personProperties : meta.eventProperties)].map((k) => (
            <option key={k} value={k} />
          ))}
        </datalist>
      </div>
      <details className="an-more">
        <summary>{t('chartOptions')}</summary>
        <div className="an-row an-wrap">
          <label className="ui-field an-inline-field">
            <span className="label">{t('retentionReference')}</span>
            <select className="select" value={q.reference ?? 'period0'} onChange={(e) => set({ ...q, reference: e.target.value as RetentionQuery['reference'] })}>
              <option value="period0">{t('retentionPeriod0')}</option>
              <option value="previous">{t('retentionPrevious')}</option>
            </select>
          </label>
          <label className="ui-field an-inline-field">
            <span className="label">{t('retentionMean')}</span>
            <select className="select" value={q.mean ?? 'weighted'} onChange={(e) => set({ ...q, mean: e.target.value as RetentionQuery['mean'] })}>
              <option value="weighted">{t('retentionWeighted')}</option>
              <option value="simple">{t('retentionSimple')}</option>
            </select>
          </label>
          <label className="ui-field an-inline-field">
            <span className="label">{t('retentionLabels')}</span>
            <select className="select" value={q.labelStart ?? 0} onChange={(e) => set({ ...q, labelStart: Number(e.target.value) as 0 | 1 })}>
              <option value={0}>{t('retentionFrom0')}</option>
              <option value={1}>{t('retentionFrom1')}</option>
            </select>
          </label>
          <label className="ui-field an-inline-field">
            <span className="label">{t('retentionChartType')}</span>
            <select className="select" value={q.chart ?? 'line'} onChange={(e) => set({ ...q, chart: e.target.value as RetentionQuery['chart'] })}>
              <option value="line">{t('displays.line')}</option>
              <option value="bar">{t('displays.bar')}</option>
            </select>
          </label>
          <label className="ui-field an-inline-field">
            <span className="label">{t('retentionShow')}</span>
            <select className="select" value={q.show ?? 'both'} onChange={(e) => set({ ...q, show: e.target.value as RetentionQuery['show'] })}>
              <option value="both">{t('retentionBoth')}</option>
              <option value="graph">{t('retentionGraph')}</option>
              <option value="table">{t('retentionTable')}</option>
            </select>
          </label>
        </div>
      </details>
      <details className="an-more">
        <summary>{t('globalFilters')}</summary>
        <FilterList filters={q.filters} onChange={(filters) => set({ ...q, filters })} meta={meta} />
        <CohortSelect value={q.cohortId} negate={q.cohortNegate} onChange={(c) => set({ ...q, ...c })} cohorts={cohorts} />
      </details>
      <InternalToggle value={Boolean(q.excludeInternal)} onChange={(excludeInternal) => set({ ...q, excludeInternal })} available={internal} />
    </div>
  );
}

function StickinessForm({ q, set, meta, cohorts, internal }: { q: StickinessQuery; set: (q: StickinessQuery) => void; meta: ProjectMeta; cohorts: Array<{ id: string; name: string }>; internal: boolean }) {
  const t = useTranslations('analytics.editor');
  return (
    <div className="an-form">
      <p className="an-note">{t('stickyHelp')}</p>
      {q.series.map((s, i) => (
        <fieldset key={i} className="an-series">
          <legend className="an-series-legend">
            <span className={`an-s${i % 6}`}>
              <i className="an-swatch" aria-hidden="true" />
            </span>{' '}
            {t('seriesN', { n: 'ABCDE'[i] })}
          </legend>
          <div className="an-row">
            <EventInput value={s.event} onChange={(event) => set({ ...q, series: q.series.map((x, j) => (j === i ? { ...x, event } : x)) })} meta={meta} label={t('event')} />
            {q.series.length > 1 && (
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => set({ ...q, series: q.series.filter((_, j) => j !== i) })}>
                {t('removeSeries')}
              </button>
            )}
          </div>
          <FilterList filters={s.filters} onChange={(filters) => set({ ...q, series: q.series.map((x, j) => (j === i ? { ...x, filters } : x)) })} meta={meta} />
        </fieldset>
      ))}
      {q.series.length < 5 && (
        <button type="button" className="btn btn-sm" onClick={() => set({ ...q, series: [...q.series, { event: '$pageview', filters: [] }] })}>
          + {t('addSeries')}
        </button>
      )}
      <div className="an-row an-wrap">
        <DateRangePicker value={q.dateRange} onChange={(dateRange) => set({ ...q, dateRange })} />
        <select className="select" aria-label={t('interval')} value={q.interval} onChange={(e) => set({ ...q, interval: e.target.value as StickinessQuery['interval'] })}>
          {(['day', 'week', 'month'] as const).map((iv) => (
            <option key={iv} value={iv}>
              {t(`intervals.${iv}`)}
            </option>
          ))}
        </select>
      </div>
      <details className="an-more">
        <summary>{t('globalFilters')}</summary>
        <FilterList filters={q.filters} onChange={(filters) => set({ ...q, filters })} meta={meta} />
        <CohortSelect value={q.cohortId} negate={q.cohortNegate} onChange={(c) => set({ ...q, ...c })} cohorts={cohorts} />
      </details>
      <InternalToggle value={Boolean(q.excludeInternal)} onChange={(excludeInternal) => set({ ...q, excludeInternal })} available={internal} />
    </div>
  );
}

function LifecycleForm({ q, set, meta, cohorts, internal }: { q: LifecycleQuery; set: (q: LifecycleQuery) => void; meta: ProjectMeta; cohorts: Array<{ id: string; name: string }>; internal: boolean }) {
  const t = useTranslations('analytics.editor');
  return (
    <div className="an-form">
      <p className="an-note">{t('lifeHelp')}</p>
      <fieldset className="an-series">
        <div className="an-row">
          <EventInput value={q.event} onChange={(event) => set({ ...q, event })} meta={meta} label={t('event')} />
        </div>
        <FilterList filters={q.eventFilters} onChange={(eventFilters) => set({ ...q, eventFilters })} meta={meta} />
      </fieldset>
      <div className="an-row an-wrap">
        <DateRangePicker value={q.dateRange} onChange={(dateRange) => set({ ...q, dateRange })} />
        <select className="select" aria-label={t('interval')} value={q.interval} onChange={(e) => set({ ...q, interval: e.target.value as LifecycleQuery['interval'] })}>
          {(['day', 'week', 'month'] as const).map((iv) => (
            <option key={iv} value={iv}>
              {t(`intervals.${iv}`)}
            </option>
          ))}
        </select>
      </div>
      <details className="an-more">
        <summary>{t('globalFilters')}</summary>
        <FilterList filters={q.filters} onChange={(filters) => set({ ...q, filters })} meta={meta} />
        <CohortSelect value={q.cohortId} negate={q.cohortNegate} onChange={(c) => set({ ...q, ...c })} cohorts={cohorts} />
      </details>
      <InternalToggle value={Boolean(q.excludeInternal)} onChange={(excludeInternal) => set({ ...q, excludeInternal })} available={internal} />
    </div>
  );
}

function PathsForm({ q, set }: { q: PathsQuery; set: (q: PathsQuery) => void }) {
  const t = useTranslations('analytics.editor');
  return (
    <div className="an-form">
      {q.funnel && (
        <div className="an-row an-wrap" data-testid="an-paths-funnel">
          <span className="an-note">{t(`pathFunnelModes.${q.funnel.mode}`, { n: q.funnel.step + 1, prev: q.funnel.step })}</span>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => set({ ...q, funnel: null })}>
            {t('pathFunnelClear')}
          </button>
        </div>
      )}
      <div className="an-row an-wrap">
        <DateRangePicker value={q.dateRange} onChange={(dateRange) => set({ ...q, dateRange })} />
        <label className="ui-field an-inline-field">
          <span className="label">{t('startPath')}</span>
          <input className="input" placeholder="/pricing" value={q.startPath ?? ''} onChange={(e) => set({ ...q, startPath: e.target.value || null })} maxLength={500} />
        </label>
        <label className="ui-field an-inline-field">
          <span className="label">{t('endPath')}</span>
          <input className="input" placeholder="/thanks" value={q.endPath ?? ''} onChange={(e) => set({ ...q, endPath: e.target.value || null })} maxLength={500} />
        </label>
        <label className="ui-field an-inline-field">
          <span className="label">{t('pathSource')}</span>
          <select className="select" value={q.source ?? 'pageviews'} onChange={(e) => set({ ...q, source: e.target.value as PathsQuery['source'] })}>
            <option value="pageviews">{t('pathSources.pageviews')}</option>
            <option value="all">{t('pathSources.all')}</option>
          </select>
        </label>
        <label className="ui-field an-inline-field">
          <span className="label">{t('pathSteps')}</span>
          <input className="input an-num-input" type="number" min={2} max={6} value={q.steps} onChange={(e) => set({ ...q, steps: Math.min(6, Math.max(2, Number(e.target.value) || 2)) })} />
        </label>
      </div>
      <label className="ui-check">
        <input type="checkbox" checked={Boolean(q.collapseIds)} onChange={(e) => set({ ...q, collapseIds: e.target.checked })} /> {t('collapseIds')}
      </label>
      <PathPatternList
        testId="an-paths-exclude"
        label={t('pathExclude')}
        help={t('pathExcludeHelp')}
        placeholder="/admin/*"
        values={q.exclude ?? []}
        onChange={(exclude) => set({ ...q, exclude: exclude.length ? exclude : undefined })}
      />
      <PathPatternList
        testId="an-paths-groups"
        label={t('pathGroups')}
        help={t('pathGroupsHelp')}
        placeholder="/blog/*"
        values={q.groups ?? []}
        onChange={(groups) => set({ ...q, groups: groups.length ? groups : undefined })}
      />
      <p className="an-note">{(q.source ?? 'pageviews') === 'all' ? t('pathsNoteAll') : t('pathsNote')}</p>
    </div>
  );
}

const PATH_PATTERNS_MAX = 20;

/** Lista corta de patrones de camino: se escribe, Enter o Sumar la agrega, y cada uno se saca con su botón. */
function PathPatternList({ testId, label, help, placeholder, values, onChange }: { testId: string; label: string; help: string; placeholder: string; values: string[]; onChange: (v: string[]) => void }) {
  const t = useTranslations('analytics.editor');
  const [draft, setDraft] = useState('');
  const helpId = `${testId}-help`;
  const full = values.length >= PATH_PATTERNS_MAX;
  const add = () => {
    const v = draft.trim().slice(0, 500);
    if (!v || full) return;
    if (!values.includes(v)) onChange([...values, v]);
    setDraft('');
  };
  return (
    <div className="an-path-patterns" data-testid={testId}>
      <div className="an-row an-wrap">
        <label className="ui-field an-inline-field">
          <span className="label">{label}</span>
          <input
            className="input"
            placeholder={placeholder}
            value={draft}
            maxLength={500}
            disabled={full}
            aria-describedby={helpId}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                add();
              }
            }}
          />
        </label>
        <button type="button" className="btn btn-ghost btn-sm" onClick={add} disabled={!draft.trim() || full}>
          {t('pathAdd')}
        </button>
      </div>
      <p id={helpId} className="an-note">
        {help}
        {full ? ` ${t('pathListFull')}` : ''}
      </p>
      {values.length > 0 && (
        <div className="an-chips" role="group" aria-label={label}>
          {values.map((v) => (
            <button key={v} type="button" className="an-chip" aria-label={t('pathRemove', { value: v })} onClick={() => onChange(values.filter((x) => x !== v))}>
              <span className="an-chip-text">{v}</span>
              <span aria-hidden="true">×</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export function SqlForm({ q, set, onRun }: { q: SqlQuery; set: (q: SqlQuery) => void; onRun?: () => void }) {
  const t = useTranslations('analytics.sql');
  return (
    <div className="an-form">
      <label className="ui-field">
        <span className="label">{t('query')}</span>
        <textarea
          className="textarea an-sql"
          rows={8}
          spellCheck={false}
          value={q.sql}
          onChange={(e) => set({ ...q, sql: e.target.value })}
          onKeyDown={(e) => {
            if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
              e.preventDefault();
              onRun?.();
            }
          }}
        />
      </label>
      <p className="an-note">{t('help')}</p>
    </div>
  );
}

const KINDS: InsightKind[] = ['trends', 'funnel', 'retention', 'paths', 'stickiness', 'lifecycle', 'sql'];

/**
 * Editor de un insight (como "New insight" de PostHog): tipo, definición,
 * resultado al instante y guardar con nombre, sumar a un tablero.
 */
export default function InsightEditor({
  projectId,
  insight,
  initialKind,
  initialQuery,
  dashboards,
  cohorts,
  hasInternalFilters = false,
  internalDefault = false,
  canShare = false,
  annotations = [],
}: {
  hasInternalFilters?: boolean;
  /** El proyecto pide excluir gente interna en los insights nuevos (y la tiene definida). */
  internalDefault?: boolean;
  canShare?: boolean;
  annotations?: Array<{ date: string; content: string }>;
  projectId: string;
  insight: InsightDto | null;
  initialKind?: InsightKind;
  /** Consulta armada desde un embudo o un camino. */
  initialQuery?: InsightQuery;
  dashboards: Array<{ id: string; name: string; insightIds: string[] }>;
  cohorts: Array<{ id: string; name: string }>;
}) {
  const t = useTranslations('analytics.editor');
  const tc = useTranslations('analytics.common');
  const router = useRouter();
  const meta = useProjectMeta(projectId);
  const [drafts, setDrafts] = useState(() => {
    const base = withInternalDefault(DEFAULTS, internalDefault && hasInternalFilters);
    return insight ? { ...base, [insight.kind]: insight.query } : initialQuery ? { ...base, [initialQuery.kind]: initialQuery } : base;
  });
  const [sharing, setSharing] = useState(false);
  const [subscribing, setSubscribing] = useState(false);
  const [dashList, setDashList] = useState<InsightDashboardRef[]>(dashboards);
  const [pickingDashboards, setPickingDashboards] = useState(false);
  const onDashboards = insight ? dashList.filter((d) => d.insightIds.includes(insight.id)).length : 0;
  const [kind, setKind] = useState<InsightKind>(insight?.kind ?? initialQuery?.kind ?? initialKind ?? 'trends');
  const [result, setResult] = useState<InsightResult | null>(null);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [askName, setAskName] = useState(false);
  const [saved, setSaved] = useState<string | null>(null);
  const [name, setName] = useState(insight?.name ?? '');
  const query = drafts[kind] as InsightQuery;
  const cleaned = useMemo(() => clean(query), [query]);
  const key = JSON.stringify(cleaned);
  const ctl = useRef<AbortController | null>(null);
  const resultRef = useRef<HTMLElement>(null);
  const [exporting, setExporting] = useState(false);

  const exportPng = async () => {
    const node = resultRef.current;
    if (!node) return;
    setExporting(true);
    setError(null);
    try {
      const title = name || insight?.name || t(`kinds.${kind}`);
      await downloadPng(node, title, title);
    } catch {
      setError(t('exportPngFailed'));
    } finally {
      setExporting(false);
    }
  };

  const run = async () => {
    ctl.current?.abort();
    const c = new AbortController();
    ctl.current = c;
    setRunning(true);
    setError(null);
    try {
      setResult(await runQuery(projectId, cleaned, c.signal));
    } catch (err) {
      if (c.signal.aborted) return;
      setResult(null);
      if (err instanceof ApiError) {
        const base = t.has(`errors.${err.code}`) ? t(`errors.${err.code}`) : t('errors.request_failed');
        setError(err.detail ? `${base} (${err.detail})` : base);
      } else setError(t('errors.request_failed'));
    } finally {
      if (!c.signal.aborted) setRunning(false);
    }
  };

  // Se corre solo al cambiar la definición (menos SQL, que corre con el botón o ⌘↵).
  useEffect(() => {
    if (kind === 'sql') return;
    const id = setTimeout(() => void run(), 400);
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, kind]);

  const set = (q: InsightQuery) => setDrafts((d) => ({ ...d, [q.kind]: q }));

  const save = async (newName?: string) => {
    setSaving(true);
    setError(null);
    try {
      if (insight) {
        await api(`/api/analytics/insights/${insight.id}`, { method: 'PATCH', body: { name: newName ?? (name || insight.name), query: cleaned } });
        setSaved(t('saved'));
        notifyChanged();
        router.refresh();
      } else {
        const { insight: created } = await api<{ insight: InsightDto }>('/api/analytics/insights', {
          body: { projectId, name: newName ?? t('untitled'), query: cleaned },
        });
        notifyChanged();
        router.replace(`/app/pulse/insights/${created.id}`);
      }
      setAskName(false);
    } catch (err) {
      setError(apiErrorText(err, tc));
    } finally {
      setSaving(false);
    }
  };

  const duplicate = async () => {
    setSaving(true);
    setError(null);
    try {
      const { insight: created } = await api<{ insight: InsightDto }>('/api/analytics/insights', { body: { projectId, name: t('copyName', { name: (name || t('untitled')).slice(0, 180) }), query: cleaned as AnyQuery } });
      notifyChanged();
      router.push(`/app/pulse/insights/${created.id}`);
    } catch (err) {
      setError(apiErrorText(err, tc));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="app-page ui-page an-page an-editor">
      <PageHeader
        back={{ href: '/app/pulse/insights', label: t('back') }}
        title={
          insight ? (
            <TitleInput
              className="an-title-input"
              aria-label={t('name')}
              value={name}
              onValueChange={setName}
              onBlur={() => name.trim() && name !== insight.name && void save(name.trim())}
              maxLength={200}
            />
          ) : (
            t('newTitle')
          )
        }
        actions={
          <>
            {result && (
              <button type="button" className="btn" onClick={() => downloadCsv(result, name || t(`kinds.${kind}`))}>
                {t('exportCsv')}
              </button>
            )}
            {result && (
              <button type="button" className="btn" data-testid="an-export-png" disabled={exporting} aria-busy={exporting} onClick={() => void exportPng()}>
                {t('exportPng')}
              </button>
            )}
            {insight && (
              <button type="button" className="btn" disabled={saving} onClick={() => void duplicate()}>
                {t('duplicate')}
              </button>
            )}
            {insight && (
              <button type="button" className="btn" disabled={!canShare || !shareableQuery(cleaned)} title={kind === 'sql' ? t('shareNoSql') : !shareableQuery(cleaned) ? t('shareNoPersonBreakdown') : canShare ? undefined : t('shareAdminsOnly')} onClick={() => setSharing(true)}>
                {t('share')}
              </button>
            )}
            {insight && canShare && shareableQuery(cleaned) && (
              <button type="button" className="btn" onClick={() => setSubscribing(true)}>
                {t('subscribe')}
              </button>
            )}
            {insight && (
              <button type="button" className="btn" aria-haspopup="dialog" onClick={() => setPickingDashboards(true)} data-testid="an-insight-dashboards">
                {onDashboards ? t('dashboards.buttonCount', { count: onDashboards }) : t('dashboards.button')}
              </button>
            )}
            <button type="button" className="btn btn-primary" disabled={saving} onClick={() => (insight ? void save() : setAskName(true))}>
              {insight ? t('save') : t('saveAs')}
            </button>
          </>
        }
      />
      <div className="ui-tabs" role="tablist" aria-label={t('kind')}>
        {KINDS.map((k) => (
          <button
            key={k}
            type="button"
            role="tab"
            aria-selected={kind === k}
            className="ui-tab"
            disabled={Boolean(insight) && insight!.kind !== k}
            onClick={() => {
              setKind(k);
              setResult(null);
            }}
          >
            {t(`kinds.${k}`)}
          </button>
        ))}
      </div>
      <div className="an-editor-grid">
        <section className="an-editor-def" aria-label={t('definition')}>
          {query.kind === 'trends' && <TrendsForm q={query} set={set} meta={meta} cohorts={cohorts} internal={hasInternalFilters} />}
          {query.kind === 'funnel' && <FunnelForm q={query} set={set} meta={meta} cohorts={cohorts} internal={hasInternalFilters} />}
          {query.kind === 'retention' && <RetentionForm q={query} set={set} meta={meta} cohorts={cohorts} internal={hasInternalFilters} />}
          {query.kind === 'stickiness' && <StickinessForm q={query} set={set} meta={meta} cohorts={cohorts} internal={hasInternalFilters} />}
          {query.kind === 'lifecycle' && <LifecycleForm q={query} set={set} meta={meta} cohorts={cohorts} internal={hasInternalFilters} />}
          {query.kind === 'paths' && <PathsForm q={query} set={set} />}
          {query.kind === 'sql' && <SqlForm q={query} set={set} onRun={() => void run()} />}
          {query.kind === 'sql' && (
            <button type="button" className="btn btn-sm" onClick={() => void run()} disabled={running}>
              {t('run')}
            </button>
          )}
        </section>
        <section ref={resultRef} className="an-editor-result an-panel" aria-label={t('result')} aria-busy={running} data-testid="an-result">
          {saved && (
            <p className="an-saved" role="status" data-png-skip="">
              {saved}
            </p>
          )}
          {error && (
            <p className="ui-error" role="alert" data-png-skip="">
              {error}
            </p>
          )}
          {running && !result && <span className="ui-skeleton ui-skeleton-block" />}
          {result && (
            <InsightResultView
              result={result}
              display={query.kind === 'trends' ? query.display : 'line'}
              peopleHref={(ids) => `/app/pulse/persons?ids=${encodeURIComponent(ids.join(','))}`}
              annotations={annotations}
              query={cleaned}
              onLoadMore={
                query.kind === 'trends'
                  ? () => set({ ...query, breakdownLimit: (query.breakdownLimit ?? 25) + 25 })
                  : undefined
              }
              onTrendDrill={async (cell) => {
                try {
                  const r = await runQuery(projectId, { ...(cleaned as TrendsQuery), drill: cell });
                  const ids = r.kind === 'trends' ? (r.drillPersons ?? []) : [];
                  if (ids.length) router.push(`/app/pulse/persons?ids=${encodeURIComponent(ids.join(','))}&from=trends`);
                  else setError(t('drillEmpty'));
                } catch (err) {
                  setError(err instanceof ApiError && t.has(`errors.${err.code}`) ? t(`errors.${err.code}`) : t('errors.request_failed'));
                }
              }}
              onPathDrill={async (cell) => {
                try {
                  const r = await runQuery(projectId, { ...(cleaned as PathsQuery), drill: cell });
                  const ids = r.kind === 'paths' ? (r.drillPersons ?? []) : [];
                  if (ids.length) router.push(`/app/pulse/persons?ids=${encodeURIComponent(ids.join(','))}&from=${'path' in cell ? 'path' : 'paths'}`);
                  else setError(t('pathsDrillEmpty'));
                } catch (err) {
                  setError(err instanceof ApiError && t.has(`errors.${err.code}`) ? t(`errors.${err.code}`) : t('errors.request_failed'));
                }
              }}
              onRetentionCell={
                insight || kind === 'retention'
                  ? (cell) => {
                      const q = cleaned as RetentionQuery;
                      void runQuery(projectId, { ...q, drill: cell })
                        .then((r) => {
                          const ids = r.kind === 'retention' ? (r.drillPersons ?? []) : [];
                          if (ids.length) router.push(`/app/pulse/persons?ids=${encodeURIComponent(ids.join(','))}&from=retention`);
                        })
                        .catch(() => setError(t('errors.request_failed')));
                    }
                  : undefined
              }
            />
          )}
          {!running && !result && !error && kind === 'sql' && <p className="an-muted">{t('runHint')}</p>}
          {insight && (
            <p className="an-muted an-small" data-png-skip="">
              <InsightDashboardLinks insightId={insight.id} dashboards={dashList} />
            </p>
          )}
        </section>
      </div>
      {query.kind === 'funnel' && <CorrelationPanel projectId={projectId} funnel={cleaned as FunnelQuery} />}
      {insight && insight.kind === 'trends' && result?.kind === 'trends' && (
        <AlertsPanel projectId={projectId} insightId={insight.id} insightName={insight.name} seriesLabels={result.series.map((s) => s.label)} />
      )}
      {insight && insight.kind === 'funnel' && <AlertsPanel projectId={projectId} insightId={insight.id} insightName={insight.name} seriesLabels={[]} kind="funnel" />}
      {insight && insight.kind !== 'trends' && insight.kind !== 'funnel' && <p className="an-note">{t('alertsTrendsOnly')}</p>}
      {insight && (
        <SubscribeDialog open={subscribing} onClose={() => setSubscribing(false)} projectId={projectId} insights={[{ id: insight.id, name: insight.name }]} dashboards={[]} target={{ insightId: insight.id }} />
      )}
      {insight && (
        <InsightDashboardsDialog
          open={pickingDashboards}
          onClose={() => {
            setPickingDashboards(false);
            router.refresh();
          }}
          projectId={projectId}
          insightId={insight.id}
          dashboards={dashList}
          onChange={setDashList}
        />
      )}
      {insight && <ShareDialog open={sharing} onClose={() => setSharing(false)} projectId={projectId} target={{ insightId: insight.id }} />}
      <NameDialog
        open={askName}
        title={t('saveAs')}
        label={t('name')}
        initial=""
        submitLabel={t('save')}
        busy={saving}
        error={error}
        onClose={() => setAskName(false)}
        onSubmit={(n) => void save(n)}
      />
    </div>
  );
}
