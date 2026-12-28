import { getTranslations } from 'next-intl/server';
import { requireUser } from '@/lib/session';
import { sessionScope } from '@/lib/crm-visibility';
import { reportRange, type ReportRangeLabel } from '@/lib/crm-reports';
import {
  ATTRIBUTION_DIMENSIONS,
  ATTRIBUTION_TYPES,
  attributionReport,
  modelsFor,
  type AttributionDimension,
  type AttributionModel,
  type AttributionType,
} from '@/lib/crm-attribution';
import { getCrmSettings } from '@/lib/crm-currency';
import ReportsSubnav from '@/components/crm/ReportsSubnav';
import AttributionView from '@/components/crm/AttributionView';

export const dynamic = 'force-dynamic';

const RANGE_LABELS: ReportRangeLabel[] = ['7d', '30d', '90d', 'quarter', '12m'];

function pick<T extends string>(v: string | string[] | undefined, list: readonly T[], fallback: T): T {
  return typeof v === 'string' && (list as readonly string[]).includes(v) ? (v as T) : fallback;
}

/** Reportes de atribución (HubSpot: Reports › Attribution): contactos, deals y revenue por canal, campaña o formulario. */
export default async function CrmAttributionPage(props: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [{ locale }, sp] = await Promise.all([props.params, props.searchParams]);
  const user = await requireUser(locale);
  const t = await getTranslations({ locale, namespace: 'crm' });
  const scope = await sessionScope(user);

  const type = pick<AttributionType>(sp.type, ATTRIBUTION_TYPES, 'contact');
  // Un modelo que este reporte no tiene (en W en contactos, por ejemplo) vuelve al lineal.
  const model = pick<AttributionModel>(sp.model, modelsFor(type), 'linear');
  const dimension = pick<AttributionDimension>(sp.by, ATTRIBUTION_DIMENSIONS, 'channel');
  const rangeLabel = pick<ReportRangeLabel>(sp.range, RANGE_LABELS, '90d');
  const range = reportRange(rangeLabel);

  const [report, settings] = await Promise.all([
    attributionReport(user.id, { type, dimension, from: range.from, to: range.to, scope: scope ?? undefined }),
    getCrmSettings(user.id),
  ]);

  return (
    <div className="app-page">
      <div className="page-head">
        <h1 className="app-title">{t('reports.title')}</h1>
      </div>
      <ReportsSubnav locale={locale} active="attribution" />
      <AttributionView
        report={report}
        model={model}
        range={rangeLabel}
        from={range.from}
        to={range.to}
        locale={locale}
        baseCurrency={settings.baseCurrency}
      />
    </div>
  );
}
