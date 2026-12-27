import { redirect } from 'next/navigation';
import TrackOverview from '@/components/track/TrackOverview';
import { realUserId, requireUser } from '@/lib/session';
import { resolveTrackHomePath } from '@/lib/track-home-resolve';
import { getTrackHome } from '@/lib/track-user-prefs';

export const dynamic = 'force-dynamic';

/**
 * La entrada de Track: abre en la vista que la persona eligió en Ajustes › Preferencias (como "Default home
 * view" de Linear): una vista fija, el cycle en curso de un team o una vista favorita. Sin elegir, o si lo
 * elegido ya no está a su alcance, el resumen: ciclo en curso, vencidas y triage por team.
 */
export default async function TrackHomePage(props: { params: Promise<{ locale: string }> }) {
  const { locale } = await props.params;
  const user = await requireUser(locale);
  const home = await resolveTrackHomePath(await getTrackHome(realUserId(user)), user);
  if (home) redirect(`/${locale}${home}`);
  return <TrackOverview locale={locale} />;
}
