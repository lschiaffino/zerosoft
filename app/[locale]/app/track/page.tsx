import { redirect } from 'next/navigation';
import TrackOverview from '@/components/track/TrackOverview';
import { realUserId, requireUser } from '@/lib/session';
import { trackHomePath } from '@/lib/track-home';
import { getTrackHomeView } from '@/lib/track-user-prefs';

export const dynamic = 'force-dynamic';

/**
 * La entrada de Track: abre en la vista que la persona eligió en Ajustes › Preferencias (como "Default home
 * view" de Linear). Sin elegir, el resumen: ciclo en curso, vencidas y triage por team.
 */
export default async function TrackHomePage(props: { params: Promise<{ locale: string }> }) {
  const { locale } = await props.params;
  const user = await requireUser(locale);
  const home = trackHomePath(await getTrackHomeView(realUserId(user)));
  if (home) redirect(`/${locale}${home}`);
  return <TrackOverview locale={locale} />;
}
