'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { useSearchParams } from 'next/navigation';
import { Link, usePathname, useRouter } from '@/i18n/navigation';
import { ACTION_PREFIX } from '@/lib/analytics/types';
import { CHANNEL_KEYS, WEB_FILTER_KEYS, type ChannelKey, type WebFilter, type WebFilterKey } from '@/lib/analytics/more-types';
import type { WebResult } from '@/lib/analytics/types';
import Chart from './Chart';
import { useProjectMeta, type ProjectMeta } from './Filters';
import { bucketLabel, delta, fmtNumber, fmtPercent, runWebQuery } from './client';
import RangeSelect, { RANGES } from './RangeSelect';
import WebActiveHours from './WebActiveHours';
import { LiveVisitors, WebVitalsPanel } from './WebExtras';

type TopKey = 'pages' | 'entries' | 'exits' | 'outbound' | 'hosts' | 'referrers' | 'countries' | 'devices' | 'browsers' | 'os' | 'channels' | UtmKey;
/** Las pestañas del tile UTM, en el orden de PostHog. */
const UTM_TABS = ['utmSources', 'utmMediums', 'utmCampaigns', 'utmContents', 'utmTerms'] as const;
type UtmKey = (typeof UTM_TABS)[number];

/** Cada tabla, a qué filtro de la página lleva su fila (los clics salientes abren el link). */
const FILTER_OF: Record<TopKey, WebFilterKey | null> = {
  pages: 'path',
  entries: 'path',
  exits: 'path',
  outbound: null,
  hosts: 'host',
  referrers: 'referrer',
  utmSources: 'utm',
  utmMediums: 'utm_medium',
  utmCampaigns: 'utm_campaign',
  utmContents: 'utm_content',
  utmTerms: 'utm_term',
  countries: 'country',
  devices: 'device',
  browsers: 'browser',
  os: 'os',
  channels: 'channel',
};

function Stat({
  label,
  value,
  previous,
  format,
  invert = false,
  testId,
}: {
  label: string;
  value: number;
  previous: number | null;
  format: (n: number) => string;
  invert?: boolean;
  testId?: string;
}) {
  const t = useTranslations('analytics.web');
  const more = useTranslations('analyticsMore.web');
  const locale = useLocale();
  const d = delta(value, previous);
  const good = d === null ? null : invert ? d <= 0 : d >= 0;
  return (
    <div className="an-stat" data-testid={testId}>
      <span className="an-stat-label">{label}</span>
      <span className="an-stat-value" data-value={value}>
        {format(value)}
      </span>
      {d !== null ? (
        <span className={`an-delta ${good ? 'is-up' : 'is-down'}`}>{t('delta', { delta: `${d >= 0 ? '+' : ''}${fmtPercent(d, locale)}` })}</span>
      ) : (
        <span className="an-small an-muted">{more('noPrevious')}</span>
      )}
    </div>
  );
}

function TopTable({
  title,
  rows,
  keyLabel,
  empty,
  kind,
  filters,
  onToggle,
  display,
  extra,
  countLabel,
}: {
  title: string;
  rows: WebResult['pages'];
  keyLabel: string;
  empty: string;
  kind: TopKey;
  filters: WebFilter[];
  onToggle: (key: WebFilterKey, value: string) => void;
  display?: (key: string) => string;
  /** Una columna más al final (el tiempo promedio en Páginas principales). */
  extra?: { label: string; hint: string; value: (key: string) => string; testId: string };
  /** Título de la segunda columna (Vistas por defecto). */
  countLabel?: string;
}) {
  const t = useTranslations('analytics.web');
  const more = useTranslations('analyticsMore.web');
  const locale = useLocale();
  const max = Math.max(1, ...rows.map((r) => r.visitors));
  const filterKey = FILTER_OF[kind];
  return (
    <section className="an-top" aria-label={title} data-testid={`an-top-${kind}`}>
      <h3 className="an-h3">{title}</h3>
      {rows.length === 0 ? (
        <p className="an-muted an-small">{empty}</p>
      ) : (
        <table className={`table table-compact an-top-table${extra ? ' has-extra' : ''}`}>
          <thead>
            <tr>
              <th scope="col">{keyLabel}</th>
              <th scope="col" className="num">
                {t('visitors')}
              </th>
              <th scope="col" className="num">
                {countLabel ?? t('views')}
              </th>
              {extra && (
                <th scope="col" className="num" title={extra.hint}>
                  {extra.label}
                </th>
              )}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const text = display ? display(r.key) : r.key === '(none)' ? t('none') : r.key === '$direct' ? t('direct') : r.key;
              const active = filterKey !== null && filters.some((f) => f.key === filterKey && f.value === r.key);
              return (
                <tr key={r.key}>
                  <td className="an-top-key">
                    <span className="an-top-bar" style={{ width: `${(r.visitors / max) * 100}%` }} aria-hidden="true" />
                    {filterKey ? (
                      <button type="button" className="an-top-filter" aria-pressed={active} title={more('filterBy', { value: text })} onClick={() => onToggle(filterKey, r.key)}>
                        {text}
                      </button>
                    ) : (
                      <a className="an-top-filter an-top-out" href={r.key} target="_blank" rel="noopener noreferrer nofollow" title={more('outbound.open', { url: r.key })}>
                        {text}
                      </a>
                    )}
                  </td>
                  <td className="num">{fmtNumber(r.visitors, locale)}</td>
                  <td className="num">{fmtNumber(r.views, locale)}</td>
                  {extra && (
                    <td className="num" data-testid={extra.testId}>
                      {extra.value(r.key)}
                    </td>
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </section>
  );
}

/**
 * Objetivo de conversión: una acción guardada o un evento propio (los de PostHog: los que no empiezan con $).
 * Vive en la URL (?goal=), como los filtros.
 */
function GoalSelect({ value, meta, label, onChange }: { value: string; meta: ProjectMeta; label: string | null | undefined; onChange: (v: string) => void }) {
  const g = useTranslations('analyticsMore.web.goal');
  const actions = meta.actions ?? [];
  const events = meta.events.filter((e) => !e.startsWith('$'));
  const known = !value || actions.some((a) => `${ACTION_PREFIX}${a.id}` === value) || events.includes(value);
  const empty = !actions.length && !events.length;
  return (
    <select
      className="select an-goal-select"
      aria-label={g('label')}
      title={empty ? g('empty') : undefined}
      data-testid="an-web-goal-select"
      value={value}
      onChange={(e) => onChange(e.target.value)}
    >
      <option value="">{g('none')}</option>
      {!known && (
        // Todavía sin sugerencias, o una acción borrada: el nombre sale del resultado.
        <option value={value}>{label ?? (label === null ? g('deleted') : value.startsWith(ACTION_PREFIX) ? '…' : value)}</option>
      )}
      {actions.length > 0 && (
        <optgroup label={g('actions')}>
          {actions.map((a) => (
            <option key={a.id} value={`${ACTION_PREFIX}${a.id}`}>
              {a.name}
            </option>
          ))}
        </optgroup>
      )}
      {events.length > 0 && (
        <optgroup label={g('events')}>
          {events.map((e) => (
            <option key={e} value={e}>
              {e}
            </option>
          ))}
        </optgroup>
      )}
    </select>
  );
}

/** Web analytics (como el tablero web de PostHog): visitantes, páginas, fuentes y dispositivos, filtrable tocando una fila. */
export default function WebOverview({ projectId, webVitals = false, canManage = false }: { projectId: string; webVitals?: boolean; canManage?: boolean }) {
  const t = useTranslations('analytics.web');
  const more = useTranslations('analyticsMore.web');
  const locale = useLocale();
  const router = useRouter();
  const pathname = usePathname();
  const search = useSearchParams();
  const rawRange = search.get('range');
  const range = RANGES.includes(rawRange as (typeof RANGES)[number]) ? (rawRange as string) : '-7d';
  const searchKey = search.toString();
  const goal = (search.get('goal') ?? '').trim().slice(0, 200);
  const meta = useProjectMeta(projectId);
  const filters = useMemo<WebFilter[]>(() => {
    const sp = new URLSearchParams(searchKey);
    const out: WebFilter[] = [];
    for (const key of WEB_FILTER_KEYS) {
      const value = sp.get(key);
      if (value) out.push({ key, value: value.slice(0, 500) });
    }
    return out;
  }, [searchKey]);
  const [data, setData] = useState<WebResult | null>(null);
  const [error, setError] = useState(false);
  const [loading, setLoading] = useState(true);
  const [tabs, setTabs] = useState<{ pages: 'pages' | 'hosts'; paths: 'entries' | 'exits' | 'outbound'; utm: UtmKey; devices: 'devices' | 'browsers' | 'os' }>({ pages: 'pages', paths: 'entries', utm: 'utmSources', devices: 'devices' });

  const setParams = useCallback(
    (change: (sp: URLSearchParams) => void) => {
      const sp = new URLSearchParams(searchKey);
      change(sp);
      const qs = sp.toString();
      router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
    },
    [router, pathname, searchKey],
  );
  const toggleFilter = useCallback(
    (key: WebFilterKey, value: string) =>
      setParams((sp) => {
        if (sp.get(key) === value) sp.delete(key);
        else sp.set(key, value);
      }),
    [setParams],
  );

  const filterKey = filters.map((f) => `${f.key}:${f.value}`).join('|');
  useEffect(() => {
    const ctl = new AbortController();
    setLoading(true);
    setError(false);
    runWebQuery(
      projectId,
      { kind: 'web', dateRange: { from: range }, compare: true, filters: filterKey ? filterKey.split('|').map(splitFilter) : undefined, goal: goal || undefined },
      ctl.signal,
    )
      .then((r) => setData(r))
      .catch((err) => {
        if (!ctl.signal.aborted) setError(Boolean(err));
      })
      .finally(() => {
        if (!ctl.signal.aborted) setLoading(false);
      });
    return () => ctl.abort();
  }, [projectId, range, filterKey, goal]);

  const n = (v: number) => fmtNumber(v, locale);
  const secs = (v: number) => (v >= 60 ? `${Math.floor(v / 60)}m ${v % 60}s` : `${v}s`);
  const channelLabel = (k: string) => (CHANNEL_KEYS.includes(k as ChannelKey) ? more(`channels.${k as ChannelKey}`) : k);
  const chipValue = (f: WebFilter) => {
    if (f.key === 'channel') return channelLabel(f.value);
    if (f.value === '(none)') return t('none');
    if (f.value === '$direct') return t('direct');
    return f.value;
  };
  const tableProps = { filters, onToggle: toggleFilter, empty: filters.length ? more('emptyFiltered') : t('emptyTable') };
  const nothing = data !== null && data.stats.pageviews.value === 0 && (data.stats.pageviews.previous ?? 0) === 0;

  return (
    <div className="an-web" aria-busy={loading}>
      <div className="an-toolbar">
        <RangeSelect value={range} onChange={(v) => setParams((sp) => (v === '-7d' ? sp.delete('range') : sp.set('range', v)))} />
        <GoalSelect value={goal} meta={meta} label={data?.goal?.goal === goal ? data.goal.label : undefined} onChange={(v) => setParams((sp) => (v ? sp.set('goal', v) : sp.delete('goal')))} />
        <LiveVisitors projectId={projectId} />
        <Link href="/app/pulse/events" className="an-link" data-tour="pulse-live">
          {t('seeEvents')}
        </Link>
      </div>
      {filters.length > 0 && (
        <div className="an-chips" role="group" aria-label={more('filtersLabel')} data-testid="an-web-chips">
          {filters.map((f) => (
            <button
              key={f.key}
              type="button"
              className="an-chip"
              aria-label={more('removeFilter', { name: more(`filterKeys.${f.key}`), value: chipValue(f) })}
              onClick={() => setParams((sp) => sp.delete(f.key))}
            >
              <span className="an-chip-text">
                {more(`filterKeys.${f.key}`)}: {chipValue(f)}
              </span>
              <span aria-hidden="true">×</span>
            </button>
          ))}
          {filters.length > 1 && (
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setParams((sp) => filters.forEach((f) => sp.delete(f.key)))}>
              {more('clearFilters')}
            </button>
          )}
        </div>
      )}
      {error && (
        <p className="ui-error" role="alert">
          {t('error')}
        </p>
      )}
      {!data && loading && <span className="ui-skeleton ui-skeleton-block" />}
      {data && (
        <>
          {nothing &&
            (filters.length > 0 ? (
              <div className="an-callout">
                <p>{more('noDataFiltered')}</p>
              </div>
            ) : data.hasPageviews ? (
              <div className="an-callout">
                <p>{more('noDataPeriod')}</p>
              </div>
            ) : (
              <div className="an-callout">
                <p>{t('noData')}</p>
                <Link href="/app/pulse/settings" className="btn btn-sm btn-primary">
                  {t('install')}
                </Link>
              </div>
            ))}
          {/* Anclajes del tour de Pulse (lib/tours/pulse.ts): los números y, arriba, Ver eventos en vivo. */}
          <div className="an-stats" data-tour="pulse-stats">
            <Stat label={t('visitors')} value={data.stats.visitors.value} previous={data.stats.visitors.previous} format={n} />
            <Stat label={t('pageviews')} value={data.stats.pageviews.value} previous={data.stats.pageviews.previous} format={n} />
            <Stat label={t('sessions')} value={data.stats.sessions.value} previous={data.stats.sessions.previous} format={n} />
            <Stat label={t('bounceRate')} value={data.stats.bounceRate.value} previous={data.stats.bounceRate.previous} format={(v) => fmtPercent(v, locale)} invert />
            <Stat label={t('duration')} value={data.stats.avgDurationSec.value} previous={data.stats.avgDurationSec.previous} format={secs} />
          </div>
          {data.goal && (
            <section className="an-goal" aria-labelledby="an-goal-title" data-testid="an-web-goal">
              <h3 className="an-h3" id="an-goal-title">
                {more('goal.title', { name: data.goal.label ?? more('goal.deleted') })}
              </h3>
              <div className="an-stats">
                <Stat label={more('goal.conversions')} value={data.goal.conversions.value} previous={data.goal.conversions.previous} format={n} testId="an-goal-conversions" />
                <Stat label={more('goal.unique')} value={data.goal.uniqueConversions.value} previous={data.goal.uniqueConversions.previous} format={n} testId="an-goal-unique" />
                <Stat
                  label={more('goal.rate')}
                  value={data.goal.conversionRate.value}
                  previous={data.goal.conversionRate.previous}
                  format={(v) => fmtPercent(v, locale)}
                  testId="an-goal-rate"
                />
              </div>
              <p className="an-note">{more('goal.rateHint')}</p>
            </section>
          )}
          <div className="an-panel">
            <Chart
              labels={data.buckets.map((b) => bucketLabel(b, locale))}
              series={[
                { label: t('visitors'), data: data.visitors },
                { label: t('pageviews'), data: data.pageviews },
              ]}
              summary={t('chartSummary', { visitors: n(data.stats.visitors.value), pageviews: n(data.stats.pageviews.value) })}
            />
          </div>
          <p className="an-note">{more('filterHint')}</p>
          <div className="an-tops">
            <div className="an-top-tabs">
              <div className="ui-tabs" role="tablist" aria-label={t('pages')}>
                {(['pages', 'hosts'] as const).map((k) => (
                  <button key={k} type="button" role="tab" aria-selected={tabs.pages === k} className="ui-tab" onClick={() => setTabs((x) => ({ ...x, pages: k }))}>
                    {k === 'pages' ? t('pages') : more('hosts')}
                  </button>
                ))}
              </div>
              {tabs.pages === 'pages' ? (
                <TopTable
                  title={t('pages')}
                  rows={data.pages}
                  keyLabel={t('path')}
                  kind="pages"
                  extra={{
                    label: more('timeOnPage.label'),
                    hint: more('timeOnPage.hint'),
                    value: (k) => (data.timeOnPage?.[k] === undefined ? more('timeOnPage.none') : secs(data.timeOnPage[k])),
                    testId: 'an-time-on-page',
                  }}
                  {...tableProps}
                />
              ) : (
                <TopTable title={more('hosts')} rows={data.hosts} keyLabel={more('host')} kind="hosts" {...tableProps} />
              )}
            </div>
            <div className="an-top-tabs" data-testid="an-web-paths">
              <div className="ui-tabs" role="tablist" aria-label={more('pathsLabel')}>
                {(['entries', 'exits', 'outbound'] as const).map((k) => (
                  <button
                    key={k}
                    type="button"
                    role="tab"
                    aria-selected={tabs.paths === k}
                    className="ui-tab"
                    data-testid={`an-paths-tab-${k}`}
                    onClick={() => setTabs((x) => ({ ...x, paths: k }))}
                  >
                    {k === 'entries' ? t('entries') : k === 'exits' ? more('exits') : more('outbound.tab')}
                  </button>
                ))}
              </div>
              {tabs.paths === 'entries' ? (
                <TopTable title={t('entries')} rows={data.entries} keyLabel={t('path')} kind="entries" {...tableProps} />
              ) : tabs.paths === 'exits' ? (
                <TopTable title={more('exits')} rows={data.exits ?? []} keyLabel={t('path')} kind="exits" {...tableProps} />
              ) : (
                <TopTable
                  title={more('outbound.title')}
                  rows={data.outboundClicks ?? []}
                  keyLabel={more('outbound.url')}
                  countLabel={more('outbound.clicks')}
                  kind="outbound"
                  display={(k) => k.replace(/^https?:\/\//i, '')}
                  {...tableProps}
                  empty={filters.length ? more('emptyFiltered') : more('outbound.empty')}
                />
              )}
            </div>
            <TopTable title={more('channelsTitle')} rows={data.channels} keyLabel={more('channel')} kind="channels" display={channelLabel} {...tableProps} />
            <TopTable title={t('referrers')} rows={data.referrers} keyLabel={t('source')} kind="referrers" {...tableProps} />
            <div className="an-top-tabs" data-testid="an-web-utm">
              <div className="ui-tabs" role="tablist" aria-label={more('utm.title')}>
                {UTM_TABS.map((k) => (
                  <button
                    key={k}
                    type="button"
                    role="tab"
                    aria-selected={tabs.utm === k}
                    className="ui-tab"
                    data-testid={`an-utm-tab-${k}`}
                    onClick={() => setTabs((x) => ({ ...x, utm: k }))}
                  >
                    {more(`utm.${k}`)}
                  </button>
                ))}
              </div>
              <TopTable
                title={more(`utm.${tabs.utm}Title`)}
                rows={data[tabs.utm] ?? []}
                keyLabel={more(`utm.${tabs.utm}`)}
                kind={tabs.utm}
                {...tableProps}
                empty={filters.length ? more('emptyFiltered') : more('utm.empty')}
              />
            </div>
            <TopTable title={t('countries')} rows={data.countries} keyLabel={t('country')} kind="countries" {...tableProps} />
            <div className="an-top-tabs">
              <div className="ui-tabs" role="tablist" aria-label={t('tech')}>
                {(['devices', 'browsers', 'os'] as const).map((k) => (
                  <button key={k} type="button" role="tab" aria-selected={tabs.devices === k} className="ui-tab" onClick={() => setTabs((x) => ({ ...x, devices: k }))}>
                    {t(k)}
                  </button>
                ))}
              </div>
              <TopTable title={t(tabs.devices)} rows={data[tabs.devices]} keyLabel={t('value')} kind={tabs.devices} {...tableProps} />
            </div>
          </div>
          {data.activeHours && <WebActiveHours data={data.activeHours} />}
          <WebVitalsPanel projectId={projectId} range={range} filters={filters} enabled={webVitals} canManage={canManage} />
        </>
      )}
    </div>
  );
}

function splitFilter(raw: string): WebFilter {
  const at = raw.indexOf(':');
  return { key: raw.slice(0, at) as WebFilterKey, value: raw.slice(at + 1) };
}
