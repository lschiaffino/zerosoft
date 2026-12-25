import { getTranslations } from 'next-intl/server';
import { Link } from '@/i18n/navigation';
import { realUserId, requireUser } from '@/lib/session';
import { searchIssues } from '@/lib/track-search';
import { isSearchable, normalizeSearchQuery, type Excerpt } from '@/lib/track-search-text';
import { formatDay, toIsoDay } from '@/lib/track-tasks';
import EmptyState from '@/components/ui/EmptyState';
import { StatusDot } from '@/components/track/glyphs';
import TrackSearchBox from '@/components/track/TrackSearchBox';
import TrackRecentIssues from '@/components/track/TrackRecentIssues';
import '@/styles/track-search.css';

export const dynamic = 'force-dynamic';

function Marked({ excerpt }: { excerpt: Excerpt }) {
  return (
    <>
      {excerpt.before}
      <mark className="track-find-mark">{excerpt.hit}</mark>
      {excerpt.after}
    </>
  );
}

/**
 * Track › Search (como la búsqueda de Linear): issues por ID, título, descripción o comentarios, con el texto
 * que coincide a la vista. Se busca al confirmar (?q=), no por tecla.
 */
export default async function TrackSearchPage(props: { params: Promise<{ locale: string }>; searchParams: Promise<{ q?: string | string[] }> }) {
  const { locale } = await props.params;
  const sp = await props.searchParams;
  const user = await requireUser(locale);
  const t = await getTranslations({ locale, namespace: 'trackList' });
  const query = normalizeSearchQuery(typeof sp.q === 'string' ? sp.q : '');
  const result = isSearchable(query) ? await searchIssues(user.team?.id ?? null, user.id, query) : null;
  const today = toIsoDay(new Date());

  return (
    <div className="app-page track-page ui-page track-find-page" data-testid="track-search-page">
      <h1 className="track-list-title">{t('search.title')}</h1>
      <TrackSearchBox initial={query} />
      {!result ? (
        <>
          <p className="ui-help track-find-hint" data-testid="track-search-hint">
            {query ? t('search.tooShort') : t('search.hint')}
          </p>
          {query ? null : <TrackRecentIssues userId={realUserId(user)} />}
        </>
      ) : result.hits.length === 0 ? (
        <EmptyState title={t('search.emptyTitle', { query })} body={t('search.emptyBody')} />
      ) : (
        <>
          {result.fuzzy ? (
            <p className="track-find-fuzzy" data-testid="track-search-fuzzy" role="status">
              {t('search.fuzzy', { query })}
            </p>
          ) : null}
          <p className="ui-help track-find-count" data-testid="track-search-count" aria-live="polite">
            {result.total > result.hits.length ? t('search.countCapped', { shown: result.hits.length, total: result.total }) : t('search.count', { count: result.total })}
          </p>
          <ul className="track-find-results" role="list" data-testid="track-search-results">
            {result.hits.map((hit) => (
              <li key={hit.id}>
                <Link href={`/app/track/issues/${hit.id}`} className="track-find-hit" data-testid="track-search-hit" data-match={hit.where}>
                  <span className="track-find-hit-main">
                    <StatusDot color={hit.statusColor} category={hit.statusCategory} />
                    <span className="track-identifier track-find-id">{hit.identifier}</span>
                    <span className="track-find-title">{hit.where === 'title' && hit.excerpt ? <Marked excerpt={hit.excerpt} /> : hit.title}</span>
                  </span>
                  {hit.excerpt && hit.where !== 'title' ? (
                    <span className="track-find-excerpt" data-testid="track-search-excerpt">
                      <span className="track-find-where">{t(hit.where === 'comment' ? 'search.inComment' : 'search.inDescription')}</span>
                      <Marked excerpt={hit.excerpt} />
                    </span>
                  ) : null}
                  <span className="track-find-meta">
                    {[hit.teamName, hit.statusName, hit.assigneeName, t('search.updated', { date: formatDay(hit.updatedAt.slice(0, 10), locale, today) })].filter(Boolean).join(' · ')}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
