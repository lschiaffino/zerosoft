'use client';

import { useMemo, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import LocalDate from '@/components/ui/LocalDate';
import CollectionPage from './CollectionPage';
import { EMPTY_LIBRARY_FILTER, filterLibrary, isFiltered, libraryCreators, libraryKinds, type LibraryFilter } from '@/lib/analytics/insight-library';
import { INSIGHT_KINDS } from '@/lib/analytics/types';
import type { InsightLibraryItem } from '@/lib/analytics/records';

/**
 * Insights guardados con búsqueda por nombre y filtros por tipo y autor, como
 * la lista de PostHog. Filtra en el navegador: la página trae hasta 500.
 */
export default function InsightLibrary({ projectId, items, me }: { projectId: string; items: InsightLibraryItem[]; me: string }) {
  const t = useTranslations('analytics.insights');
  const tk = useTranslations('analytics.editor.kinds');
  const locale = useLocale();
  const [filter, setFilter] = useState<LibraryFilter>(EMPTY_LIBRARY_FILTER);
  const set = (patch: Partial<LibraryFilter>) => setFilter((f) => ({ ...f, ...patch }));

  const kinds = useMemo(() => libraryKinds(items, INSIGHT_KINDS), [items]);
  const creators = useMemo(() => libraryCreators(items, me), [items, me]);
  const shown = useMemo(() => filterLibrary(items, filter), [items, filter]);
  const filtered = isFiltered(filter);

  const toolbar =
    items.length > 0 ? (
      <div className="an-toolbar" role="search" aria-label={t('filtersLabel')}>
        <input
          className="input an-search"
          type="search"
          data-testid="an-insights-search"
          placeholder={t('search')}
          aria-label={t('search')}
          value={filter.q}
          maxLength={200}
          onChange={(e) => set({ q: e.target.value })}
          onKeyDown={(e) => {
            if (e.key === 'Escape' && filter.q) {
              e.preventDefault();
              set({ q: '' });
            }
          }}
        />
        <select className="select" data-testid="an-insights-type" aria-label={t('typeLabel')} value={filter.kind} onChange={(e) => set({ kind: e.target.value })}>
          <option value="">{t('allTypes')}</option>
          {kinds.map((k) => (
            <option key={k} value={k}>
              {tk(k)}
            </option>
          ))}
        </select>
        <select className="select" data-testid="an-insights-creator" aria-label={t('creatorLabel')} value={filter.creator} onChange={(e) => set({ creator: e.target.value })}>
          <option value="">{t('anyone')}</option>
          {creators.map((c) => (
            <option key={c.id} value={c.id}>
              {c.isMe ? t('me', { name: c.name }) : c.name}
            </option>
          ))}
        </select>
        {filtered && (
          <button type="button" className="btn btn-ghost btn-sm" data-testid="an-insights-clear" onClick={() => setFilter(EMPTY_LIBRARY_FILTER)}>
            {t('clearFilters')}
          </button>
        )}
        <span className="an-muted an-small" role="status" data-testid="an-insights-count">
          {filtered ? t('countFiltered', { shown: shown.length, total: items.length }) : t('count', { total: items.length })}
        </span>
      </div>
    ) : null;

  return (
    <CollectionPage
      kind="insights"
      projectId={projectId}
      canCreate
      canEdit
      extra={toolbar}
      columns={[t('createdBy'), t('updated')]}
      noMatch={
        filtered ? (
          <p className="an-empty-result" data-testid="an-insights-nomatch">
            {t('noMatch')}
          </p>
        ) : undefined
      }
      items={shown.map((i) => ({
        id: i.id,
        name: i.name,
        meta: tk(i.kind),
        cells: [i.creatorName ?? t('unknownCreator'), <LocalDate key="u" value={i.updatedAt} locale={locale} kind="date" />],
        href: `/app/pulse/insights/${i.id}`,
      }))}
    />
  );
}
