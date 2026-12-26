import { getTranslations } from 'next-intl/server';
import EmptyState from '@/components/ui/EmptyState';
import type { DeletedIssueFound } from '@/lib/track-trash-lookup';

const DAY_MS = 86_400_000;

/**
 * La página de un issue que está en "Borrados hace poco": dice que se borró, cuánto le queda y lleva a la
 * papelera de su team, donde se restaura. Solo llega acá quien ve el team (lib/track-trash-lookup.ts).
 */
export default async function DeletedIssueNotice({ locale, issue }: { locale: string; issue: DeletedIssueFound }) {
  const t = await getTranslations({ locale, namespace: 'track.trash' });
  const count = Math.max(0, Math.ceil((new Date(issue.purge_at).getTime() - Date.now()) / DAY_MS));
  return (
    <div className="app-page track-page" data-testid="track-issue-deleted">
      <EmptyState
        title={t('goneTitle')}
        body={t('goneBody', { id: issue.identifier, title: issue.title, team: issue.project.name, count })}
        action={{ label: t('goneAction'), href: `/app/track/team/${encodeURIComponent(issue.project.slug.toUpperCase())}/deleted` }}
        product="track"
      />
    </div>
  );
}
