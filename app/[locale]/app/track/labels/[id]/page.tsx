import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { isWorkspaceAdmin, realUserId, requireUser } from '@/lib/session';
import { listProjectMetas } from '@/lib/track-data';
import { getAccessibleLabel } from '@/lib/track-entity-favorites';
import { listLabels, safeLabelColor, trackWorkspaceId } from '@/lib/track-labels';
import { WORKSPACE_ISSUE_GROUPS } from '@/lib/track-views';
import { Link } from '@/i18n/navigation';
import TrackIssueList from '@/components/track/TrackIssueList';
import FavoriteStar from '@/components/track/planning/FavoriteStar';

export const dynamic = 'force-dynamic';

const DEFAULTS = { group: 'status' as const, sort: 'updated' as const };

/**
 * Página de un label, como en Linear: los issues del workspace que lo llevan
 * (si es un grupo, los que llevan alguno de sus labels), con la lista
 * compartida (filtros, display, lista o tablero) y la estrella de Favoritos.
 * Se llega desde el número de issues del label en Ajustes y desde Favoritos.
 */
export default async function LabelPage(props: { params: Promise<{ locale: string; id: string }> }) {
  const { locale, id } = await props.params;
  const user = await requireUser(locale);
  const scope = { teamId: user.team?.id ?? null, ownerId: user.id };
  const label = await getAccessibleLabel(id, scope);
  if (!label) notFound();
  const t = await getTranslations({ locale, namespace: 'track' });
  const [projects, all] = await Promise.all([listProjectMetas(scope.teamId, user.id), listLabels(trackWorkspaceId(scope.teamId, scope.ownerId))]);
  const labelIds = [label.id, ...all.filter((l) => l.parent_id === label.id).map((l) => l.id)];

  return (
    <div className="app-page track-page ui-page" data-testid="track-label-page" data-label-id={label.id}>
      <TrackIssueList
        scope={{ labelIds }}
        viewKey={`label:${label.id}`}
        userId={realUserId(user)}
        groups={WORKSPACE_ISSUE_GROUPS}
        defaults={DEFAULTS}
        initialProjects={projects}
        canDelete={isWorkspaceAdmin(user)}
        // Un issue nuevo desde acá lleva el label (un grupo no se pone en issues: sin label por defecto).
        createDefaults={labelIds.length === 1 ? { labels: [{ id: label.id, name: label.name, color: safeLabelColor(label.color) }] } : undefined}
        tabs={
          <div className="track-label-page-head">
            <nav className="tp-crumbs" aria-label={t('labelsSettings.title')}>
              <Link href="/app/track/settings">{t('labelsSettings.title')}</Link>
              <span aria-hidden="true">›</span>
            </nav>
            <h1 className="track-list-title track-label-page-title">
              <span className="track-label-dot" style={{ background: safeLabelColor(label.color) }} aria-hidden="true" />
              <span className="track-label-page-name">{label.name}</span>
            </h1>
            <FavoriteStar kind="label" id={label.id} />
          </div>
        }
        empty={{ title: t('labelPage.empty'), body: t('labelPage.emptyBody') }}
      />
    </div>
  );
}
