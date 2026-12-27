import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import NoProject from '@/components/analytics/NoProject';
import InsightLibrary from '@/components/analytics/InsightLibrary';
import { analyticsPage } from '@/lib/analytics/page';
import { listInsightLibrary } from '@/lib/analytics/records';

export const dynamic = 'force-dynamic';

export async function generateMetadata(props: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await props.params;
  const t = await getTranslations({ locale, namespace: 'analytics' });
  return { title: `${t('sidebar.insights')} · Pulse` };
}

/** Insights guardados del proyecto, con búsqueda y filtros por tipo y autor. */
export default async function AnalyticsInsightsPage(props: { params: Promise<{ locale: string }> }) {
  const { locale } = await props.params;
  const [ctx, t] = await Promise.all([analyticsPage(locale), getTranslations({ locale, namespace: 'analytics.insights' })]);
  if (!ctx.project) return <NoProject title={t('title')} canManage={ctx.canManage} />;
  const items = await listInsightLibrary(ctx.project.id);
  return <InsightLibrary projectId={ctx.project.id} items={items} me={ctx.personId} />;
}
