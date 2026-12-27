import TrackOverview from '@/components/track/TrackOverview';

export const dynamic = 'force-dynamic';

/** El resumen de teams con dirección propia: se llega desde el sidebar aunque Track abra en otra vista. */
export default async function TrackOverviewOwnPage(props: { params: Promise<{ locale: string }> }) {
  const { locale } = await props.params;
  return <TrackOverview locale={locale} />;
}
