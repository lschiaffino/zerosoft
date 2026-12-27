import { getTranslations } from 'next-intl/server';
import { Link } from '@/i18n/navigation';
import { isWorkspaceAdmin, realUserId, requireUser } from '@/lib/session';
import { hasFleetGithub, listProjectMetas, MY_ISSUES_TABS, type MyIssuesTab } from '@/lib/track-data';
import TrackIssueList from '@/components/track/TrackIssueList';
import TrackReviewRequests from '@/components/track/TrackReviewRequests';
import EmptyState from '@/components/ui/EmptyState';
import { MY_ISSUE_GROUPS, WORKSPACE_ISSUE_GROUPS } from '@/lib/track-views';

export const dynamic = 'force-dynamic';

const DEFAULTS = { group: 'status' as const, sort: 'updated' as const };
/** Assigned abre en el orden de foco de Linear: urgente, con SLA, lo que frena a otros, el cycle en curso y el resto. */
const FOCUS_DEFAULTS = { group: 'focus' as const, sort: 'updated' as const };

/**
 * Mis issues (como My issues de Linear): pestañas Assigned, Created,
 * Subscribed, Activity y Reviews (pull requests vinculados que piden tu review) a la izquierda; Filter y Display a la derecha, en la
 * misma fila. Assigned agrupa por foco (lib/track-focus) y las demás por status; se puede pasar a team o project.
 */
export default async function MyTasksPage(props: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ tab?: string }>;
}) {
  const { locale } = await props.params;
  const sp = await props.searchParams;
  const tab: MyIssuesTab = MY_ISSUES_TABS.includes(sp.tab as MyIssuesTab) ? (sp.tab as MyIssuesTab) : 'assigned';

  const user = await requireUser(locale);
  const t = await getTranslations({ locale, namespace: 'track' });
  const me = realUserId(user);
  const projects = await listProjectMetas(user.team?.id ?? null, user.id);
  // Reviews sale de la cuenta de GitHub en Fleet: sin una, el vacío lleva a conectarla.
  const github = tab === 'reviews' ? await hasFleetGithub(user.id, me) : true;
  const empty =
    tab === 'reviews'
      ? github
        ? { title: t('myTasks.emptyTab.reviews'), body: t('myTasks.reviewsBody'), action: null }
        : {
            title: t('myTasks.reviewsNoGithub'),
            body: t('myTasks.reviewsNoGithubBody'),
            action: { label: t('myTasks.reviewsConnect'), href: '/app/fleet/settings', testId: 'track-my-reviews-connect' },
          }
      : { title: t(`myTasks.emptyTab.${tab}`), body: t('myTasks.emptyBody') };

  const tabs = (
    <>
      <h1 className="track-list-title">{t('myTasks.title')}</h1>
      <nav className="track-team-tabs track-list-pagetabs" aria-label={t('myTasks.tabs.label')} data-testid="track-my-tabs">
        {MY_ISSUES_TABS.map((key) => (
          <Link
            key={key}
            href={key === 'assigned' ? '/app/track/my-tasks' : `/app/track/my-tasks?tab=${key}`}
            className={`track-team-tab${key === tab ? ' is-on' : ''}`}
            aria-current={key === tab ? 'page' : undefined}
            data-testid={`track-my-tab-${key}`}
          >
            {t(`myTasks.tabs.${key}`)}
          </Link>
        ))}
      </nav>
    </>
  );

  return (
    <div className="app-page track-page ui-page">
      {projects.length === 0 ? (
        <>
          <h1 className="track-list-title">{t('myTasks.title')}</h1>
          <EmptyState
            title={t('overview.emptyTitle')}
            body={t('issues.noProjectsBody')}
            action={{ label: t('projects.newCta'), href: '/app/track/teams?newProject=1' }}
          />
        </>
      ) : (
        <TrackIssueList
          key={tab}
          scope={{ mine: tab }}
          viewKey={`mine:${tab}`}
          userId={me}
          groups={tab === 'assigned' ? MY_ISSUE_GROUPS : WORKSPACE_ISSUE_GROUPS}
          defaults={tab === 'assigned' ? FOCUS_DEFAULTS : DEFAULTS}
          initialProjects={projects}
          canDelete={isWorkspaceAdmin(user)}
          // Lo creado en "Assigned" se asigna a mí (en Created queda sin asignar).
          createDefaults={tab === 'assigned' ? { assigneeId: me } : undefined}
          // empty: en Reviews, sin "Nuevo issue" (y con el link a Fleet si falta GitHub).
          tabs={tabs}
          empty={empty}
          testId="track-my-issues"
        />
      )}
      {/* Reviews: también los PRs que piden tu review en GitHub y no salen como issue (sin issue, o sin el pedido registrado). */}
      {tab === 'reviews' && github ? <TrackReviewRequests /> : null}
    </div>
  );
}
