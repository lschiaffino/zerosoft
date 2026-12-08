import { getTranslations } from 'next-intl/server';
import { requireUser, realUserId } from '@/lib/session';
import { listProjects } from '@/lib/track-data';
import { draftScope, listDrafts } from '@/lib/track-drafts';
import DraftsPage from '@/components/track/DraftsPage';

export const dynamic = 'force-dynamic';

/** Borradores de issues de la persona (como Linear): guardados en el servidor, se ven desde cualquier dispositivo. */
export default async function Page(props: { params: Promise<{ locale: string }> }) {
  const { locale } = await props.params;
  const user = await requireUser(locale);
  const [drafts, teams] = await Promise.all([
    listDrafts(realUserId(user), draftScope(user)),
    listProjects(user.team?.id ?? null, user.id, { pageSize: 100 }),
  ]);
  const t = await getTranslations({ locale, namespace: 'track.drafts' });
  return (
    <DraftsPage
      locale={locale}
      initialDrafts={drafts}
      teams={Object.fromEntries(teams.rows.map((p) => [p.id, p.name]))}
      title={t('title')}
    />
  );
}
