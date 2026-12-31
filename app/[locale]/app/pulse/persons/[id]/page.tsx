import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import PersonDetail from '@/components/analytics/PersonDetail';
import SyncProject from '@/components/analytics/SyncProject';
import PersonRecordings from '@/components/analytics/replay/PersonRecordings';
import { analyticsPage } from '@/lib/analytics/page';
import { recordProjectId } from '@/lib/analytics/guard';
import { requireUser } from '@/lib/session';
import { getPerson, personCohorts, personEventNames, personEvents } from '@/lib/analytics/persons';
import { personFlags } from '@/lib/analytics/person-flags';

export const dynamic = 'force-dynamic';

export async function generateMetadata(props: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await props.params;
  const t = await getTranslations({ locale, namespace: 'analytics' });
  return { title: `${t('sidebar.persons')} · Pulse` };
}

/** Una persona con su línea de tiempo, las cohortes en las que está y el valor de cada feature flag. */
export default async function AnalyticsPersonPage(props: { params: Promise<{ locale: string; id: string }> }) {
  const { locale, id } = await props.params;
  const ownerProject = await recordProjectId('persons', id, (await requireUser(locale)).id);
  if (!ownerProject) notFound();
  const ctx = await analyticsPage(locale, ownerProject);
  if (!ctx.project || ctx.project.id !== ownerProject) notFound();
  const [person, events, eventNames, cohorts] = await Promise.all([
    getPerson(ctx.project.id, id),
    personEvents(ctx.project.id, id),
    personEventNames(ctx.project.id, id),
    personCohorts(ctx.project.id, id),
  ]);
  if (!person) notFound();
  const flags = await personFlags(ctx.project.id, person, new Set(cohorts.cohorts.map((c) => c.id)));
  const cookieProject = (await analyticsPage(locale)).project?.id ?? null;
  return (
    <>
      <SyncProject projectId={ctx.project.id} currentId={cookieProject} />
      <PersonDetail
        person={person}
        projectId={ctx.project.id}
        events={events}
        eventNames={eventNames}
        cohorts={cohorts}
        flags={flags}
        canDelete={ctx.canManage}
        recordings={!ctx.canManage ? null : <PersonRecordings projectId={ctx.project.id} personId={person.id} replayEnabled={ctx.project.replay_enabled === 1} canManage={ctx.canManage} />}
      />
    </>
  );
}
