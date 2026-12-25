import { redirect } from 'next/navigation';
import TrackOverview from '@/components/track/TrackOverview';
import { realUserId, requireUser } from '@/lib/session';
import { currentCyclePath, trackHomePath } from '@/lib/track-home';
import { getTrackHomeView } from '@/lib/track-user-prefs';
import { listProjectOverview } from '@/lib/track-data';
import { toIsoDay } from '@/lib/track-tasks';

export const dynamic = 'force-dynamic';

/**
 * La entrada de Track: abre en la vista que la persona eligió en Ajustes › Preferencias (como "Default home
 * view" de Linear), también el cycle en curso. Sin elegir, el resumen: ciclo en curso, vencidas y triage por team.
 */
export default async function TrackHomePage(props: { params: Promise<{ locale: string }> }) {
  const { locale } = await props.params;
  const user = await requireUser(locale);
  const view = await getTrackHomeView(realUserId(user));
  // El cycle en curso: el de su primer team que tenga uno (como "Current cycle" de Linear).
  const home =
    view === 'cycle' ? currentCyclePath(await listProjectOverview(user.team?.id ?? null, user.id, toIsoDay(new Date()))) : trackHomePath(view);
  if (home) redirect(`/${locale}${home}`);
  return <TrackOverview locale={locale} />;
}
