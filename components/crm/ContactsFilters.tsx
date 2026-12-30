'use client';

import type { ContactPropSort } from '@/lib/crm-contact-props';
import { Fragment, useState, type ReactNode } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { usePathname, useRouter } from '@/i18n/navigation';
import { ColumnsSlot } from './ColumnToggle';
import { useCrmOptions } from './CrmViewer';
import DateRangeFilter from './DateRangeFilter';
import QuickFilterPicker from './QuickFilterPicker';
import ExportViewButton from './ExportViewButton';
import { quickFiltersFor } from '@/lib/crm-quick-filters';
import { OWNER_UNASSIGNED } from '@/lib/crm-filter-model';
import { ACTIVITY_DATE_SORTS, type ActivityDateSort } from '@/lib/crm-activity-dates';
import { thenBySort, type ExtraSort } from '@/lib/crm-list-sort';
import ThenBySelect from './ThenBySelect';

export type ContactSort =
  | 'newest'
  | 'oldest'
  | 'name'
  | 'name_desc'
  | 'email'
  | 'email_desc'
  | 'score'
  | 'score_asc'
  | ActivityDateSort
  | ContactPropSort
  | ExtraSort;

interface CustomFieldOption {
  name: string;
  label: string;
  options: string[];
}

interface ContactsFiltersProps {
  q: string;
  lifecycle: string;
  leadStatus: string;
  source: string;
  owner: string;
  /** Tag activo (?tag=) y tags disponibles. */
  tag?: string;
  tags?: Array<{ id: string; name: string }>;
  createdFrom: string;
  createdTo: string;
  /** Fecha de última actividad (filtro rápido), días YYYY-MM-DD. */
  activityFrom?: string;
  activityTo?: string;
  /** "Sin actividad" en el filtro de última actividad (?noActivity=1). */
  noActivity?: boolean;
  /** Filtros rápidos que muestra la vista (?qf=; lib/crm-quick-filters.ts). */
  qf?: string;
  /** "Exportar la vista" (admins). */
  canExport?: boolean;
  custom: Record<string, string>;
  /** Query param `filters` crudo (advanced filter builder); se preserva al navegar. */
  advanced?: string;
  sort: ContactSort;
  /** "Después por" (otro orden que desempata `sort`; '' = ninguno). */
  sort2?: string;
  owners: Array<{ value: string; label: string }>;
  customFields: CustomFieldOption[];
  /** Params que se conservan al filtrar (vista activa, columnas; lib/crm-views-shared.ts). */
  keep?: Record<string, string>;
  /** Órdenes por owner y custom fields (lib/crm-list-sort.ts). */
  extraSorts?: Array<{ value: string; label: string }>;
  /** El botón de filtros avanzados (AdvancedFilters): va en la barra, al lado de "Más filtros". */
  children?: React.ReactNode;
}

/**
 * Barra de filtros del listado de contactos: búsqueda, selects de
 * lifecycle/lead status/origen/owner/fecha/custom y sort; todo server-side
 * via query params. Las vistas guardadas están en ViewTabs.
 */
export default function ContactsFilters({
  q,
  lifecycle,
  leadStatus,
  source,
  owner,
  tag = '',
  tags = [],
  createdFrom,
  createdTo,
  activityFrom = '',
  activityTo = '',
  noActivity = false,
  qf = '',
  canExport = false,
  custom,
  advanced,
  sort,
  sort2 = '',
  owners,
  customFields,
  keep = {},
  extraSorts = [],
  children,
}: ContactsFiltersProps) {
  const t = useTranslations('crm');
  const crmOpts = useCrmOptions();
  const locale = useLocale();
  const router = useRouter();
  const pathname = usePathname();
  const [search, setSearch] = useState(q);

  function go(patch: Record<string, string | undefined>) {
    const params = new URLSearchParams();
    const current: Record<string, string | undefined> = {
      q: q || undefined,
      lifecycle: lifecycle || undefined,
      leadStatus: leadStatus || undefined,
      source: source || undefined,
      owner: owner || undefined,
      tag: tag || undefined,
      createdFrom: createdFrom || undefined,
      createdTo: createdTo || undefined,
      activityFrom: activityFrom || undefined,
      activityTo: activityTo || undefined,
      noActivity: noActivity ? '1' : undefined,
      filters: advanced || undefined,
      qf: qf || undefined,
      sort: sort !== 'newest' ? sort : undefined,
      sort2: sort2 || undefined,
      ...keep,
      ...patch,
    };
    for (const [key, value] of Object.entries(current)) {
      if (value) params.set(key, value);
    }
    for (const [name, value] of Object.entries(custom)) {
      if (`custom_${name}` in patch) continue;
      if (value) params.set(`custom_${name}`, value);
      else params.delete(`custom_${name}`);
    }
    for (const [name, value] of Object.entries(patch)) {
      if (name.startsWith('custom_') && !value) params.delete(name);
    }
    const qs = params.toString();
    router.push(qs ? `${pathname}?${qs}` : pathname);
  }

  function setCustom(name: string, value: string) {
    go({ [`custom_${name}`]: value || undefined });
  }

  const activeFilters = [
    q,
    lifecycle,
    leadStatus,
    source,
    owner,
    tag,
    createdFrom,
    createdTo,
    activityFrom,
    activityTo,
    noActivity,
    ...Object.values(custom),
  ].filter(Boolean).length;

  // Los filtros rápidos de la vista, en su orden; "Más filtros" tiene lo que no está en la fila.
  const chosen = quickFiltersFor('contacts', qf);
  // Un filtro con valor sigue a la vista aunque la vista no lo muestre (si no, quedaría aplicado sin control).
  const activeById: Record<string, unknown> = { owner, created: createdFrom || createdTo, activity: activityFrom || activityTo || noActivity, leadStatus, lifecycle };
  const shown = [...chosen, ...Object.keys(activeById).filter((id) => activeById[id] && !chosen.includes(id))];
  const inRow = (id: string) => shown.includes(id);
  const moreActive = [inRow('source') ? '' : source, inRow('tag') ? '' : tag, ...Object.values(custom)].filter(Boolean).length;
  const [moreOpen, setMoreOpen] = useState(moreActive > 0);

  const quick: Record<string, ReactNode> = {
    owner: (
      <select
        className={`filter-select${owner ? ' on' : ''}`}
        value={owner}
        onChange={(e) => go({ owner: e.target.value || undefined })}
        aria-label={t('listBar.contactOwner')}
        data-testid="contacts-owner-filter"
      >
        <option value="">{t('listBar.contactOwner')}</option>
        <option value={OWNER_UNASSIGNED}>{t('listBar.noOwner')}</option>
        {owners.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    ),
    created: (
      <DateRangeFilter
        label={t('dateFilter.created')}
        kind="past"
        from={createdFrom}
        to={createdTo}
        locale={locale}
        testId="contacts-created-filter"
        onChange={(f, tt) => go({ createdFrom: f || undefined, createdTo: tt || undefined })}
      />
    ),
    activity: (
      <DateRangeFilter
        label={t('dateFilter.activity')}
        kind="past"
        from={activityFrom}
        to={activityTo}
        locale={locale}
        testId="contacts-activity-filter"
        none={noActivity}
        onNone={() => go({ activityFrom: undefined, activityTo: undefined, noActivity: '1' })}
        onChange={(f, tt) => go({ activityFrom: f || undefined, activityTo: tt || undefined, noActivity: undefined })}
      />
    ),
    leadStatus: (
      <select
        className={`filter-select${leadStatus ? ' on' : ''}`}
        value={leadStatus}
        onChange={(e) => go({ leadStatus: e.target.value || undefined })}
        aria-label={t('contacts.filterLeadStatus')}
        data-testid="contacts-lead-status-filter"
      >
        <option value="">{t('contacts.filterLeadStatus')}</option>
        {crmOpts.all('leadStatus').map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    ),
    lifecycle: (
      <select
        className={`filter-select${lifecycle ? ' on' : ''}`}
        value={lifecycle}
        onChange={(e) => go({ lifecycle: e.target.value || undefined })}
        aria-label={t('listBar.contactLifecycle')}
        data-testid="contacts-lifecycle-filter"
      >
        <option value="">{t('listBar.contactLifecycle')}</option>
        {crmOpts.all('lifecycle').map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    ),
    source: (
      <select
        className={`filter-select${source ? ' on' : ''}`}
        value={source}
        onChange={(e) => go({ source: e.target.value || undefined })}
        aria-label={t('contacts.filterSource')}
        data-testid="contacts-source-filter"
      >
        <option value="">{t('contacts.filterSource')}</option>
        {crmOpts.all('source').map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    ),
    tag: tags.length ? (
      <select
        className={`filter-select${tag ? ' on' : ''}`}
        value={tag}
        onChange={(e) => go({ tag: e.target.value || undefined })}
        aria-label={t('tags.filter')}
        data-testid="contacts-tag-filter"
      >
        <option value="">{t('tags.filter')}</option>
        {tags.map((x) => (
          <option key={x.id} value={x.id}>
            {x.name}
          </option>
        ))}
      </select>
    ) : null,
  };
  const quickLabels: Record<string, string> = {
    owner: t('listBar.contactOwner'),
    created: t('dateFilter.created'),
    activity: t('dateFilter.activity'),
    leadStatus: t('contacts.filterLeadStatus'),
    lifecycle: t('listBar.contactLifecycle'),
    source: t('contacts.filterSource'),
    tag: t('tags.filter'),
  };

  const sortOptions: Array<{ value: string; label: string }> = [
    { value: 'newest', label: t('contacts.sortNewest') },
    { value: 'oldest', label: t('contacts.sortOldest') },
    { value: 'name', label: t('contacts.sortName') },
    { value: 'name_desc', label: t('contacts.sortNameDesc') },
    { value: 'email', label: t('contacts.sortEmail') },
    { value: 'email_desc', label: t('contacts.sortEmailDesc') },
    { value: 'score', label: t('scoring.sortHigh') },
    { value: 'score_asc', label: t('scoring.sortLow') },
    ...ACTIVITY_DATE_SORTS.map((v) => ({ value: v, label: t(`activityDates.sort.${v}`) })),
    ...extraSorts,
  ];

  return (
    // La misma barra que deals (styles/crm.css .deals-filter-bar): las tres listas se ven igual.
    <div className="filter-bar deals-filter-bar">
      <div className="filter-toolbar">
        <form
          className="filter-search"
          role="search"
          onSubmit={(e) => {
            e.preventDefault();
            go({ q: search.trim() || undefined });
          }}
        >
          <input
            className="input"
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t('contacts.searchPlaceholder')}
            aria-label={t('contacts.searchPlaceholder')}
          />
        </form>

        <div className="filter-right">
          <select
            className="filter-select filter-sort"
            data-testid="contacts-sort"
            value={sort}
            onChange={(e) => {
              const next = e.target.value;
              // El "después por" de la misma columna, o con un orden por fecha de creación, ya no desempata nada.
              go({ sort: next === 'newest' ? undefined : next, sort2: thenBySort(next, sort2, () => true) || undefined });
            }}
            aria-label={t('common.sortBy')}
          >
            {sortOptions.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
          <ThenBySelect sort={sort} value={sort2} options={sortOptions} onChange={(v) => go({ sort2: v })} testId="contacts-sort2" />
          {canExport && <ExportViewButton entity="contacts" />}
          <ColumnsSlot />
        </div>
      </div>

      <div className="filter-quick" role="group" aria-label={t('dateFilter.quickFilters')} data-testid="quick-filters" data-tour="crm-filters">
        {shown.map((id) => (
          <Fragment key={id}>{quick[id]}</Fragment>
        ))}
        <button
          type="button"
          className={`filter-more${moreOpen ? ' open' : ''}${moreActive ? ' on' : ''}`}
          onClick={() => setMoreOpen((v) => !v)}
          aria-expanded={moreOpen}
        >
          {t('common.moreFilters')}
          {moreActive > 0 && <span className="filter-count">{moreActive}</span>}
        </button>
        {/* Filtros avanzados y "Editar filtros rápidos" van juntos: el ícono no queda solo en una fila. */}
        <div className="filter-quick-tail">
          {children}
          <QuickFilterPicker entity="contacts" shown={chosen} labels={quickLabels} onChange={(v) => go({ qf: v })} />
        </div>
        {activeFilters > 0 && (
          <button
            type="button"
            className="filter-clear"
            data-testid="quick-clear"
            onClick={() => {
              setSearch('');
              go({
                q: undefined,
                lifecycle: undefined,
                leadStatus: undefined,
                source: undefined,
                owner: undefined,
                tag: undefined,
                createdFrom: undefined,
                createdTo: undefined,
                activityFrom: undefined,
                activityTo: undefined,
                noActivity: undefined,
                ...Object.fromEntries(Object.keys(custom).map((k) => [`custom_${k}`, undefined])),
              });
            }}
          >
            {t('common.clear')}
          </button>
        )}
      </div>

      {moreOpen && (
        <div className="filter-more-panel">
          {!inRow('source') && (
          <label className="filter-field">
            <span className="label">{t('contacts.filterSource')}</span>
            <select
              className={`filter-select${source ? ' on' : ''}`}
              value={source}
              onChange={(e) => go({ source: e.target.value || undefined })}
            >
              <option value="">{t('common.all')}</option>
              {crmOpts.all('source').map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
          </label>
          )}
          {tags.length > 0 && !inRow('tag') && (
            <label className="filter-field">
              <span className="label">{t('tags.filter')}</span>
              <select
                className={`filter-select${tag ? ' on' : ''}`}
                value={tag}
                onChange={(e) => go({ tag: e.target.value || undefined })}
                data-testid="tag-filter"
              >
                <option value="">{t('common.all')}</option>
                {tags.map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          {customFields.map((cf) => (
            <label key={cf.name} className="filter-field">
              <span className="label">{cf.label}</span>
              <select
                className={`filter-select${custom[cf.name] ? ' on' : ''}`}
                value={custom[cf.name] ?? ''}
                onChange={(e) => setCustom(cf.name, e.target.value)}
              >
                <option value="">{t('common.all')}</option>
                {cf.options.map((o) => (
                  <option key={o} value={o}>
                    {o}
                  </option>
                ))}
              </select>
            </label>
          ))}
        </div>
      )}
    </div>
  );
}
