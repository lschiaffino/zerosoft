'use client';

import { useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';
import ReportChart from './ReportChart';
import type { RecordReportCardData } from '@/lib/crm-record-report-cards';

/**
 * Cuerpo de una tarjeta de reporte de la ficha: el reporte propio ya filtrado
 * al registro (lib/crm-record-report-cards.ts), en su visualización, con el
 * link para abrirlo. Si no se pudo correr, un aviso calmo en su lugar.
 */
export default function RecordReportCard({
  data,
  locale,
  baseCurrency,
}: {
  data: RecordReportCardData | undefined;
  locale: string;
  baseCurrency: string;
}) {
  const t = useTranslations('crm.recordLayout.reportCard');
  if (!data || data.kind === 'error') {
    const code = data?.code ?? 'report_failed';
    return (
      <p className="muted rec-report-note" data-testid="record-report-card-error" data-code={code}>
        {t(`errors.${code}`)}
      </p>
    );
  }
  return (
    <div className="rec-report" data-testid="record-report-card-body">
      <ReportChart result={data.result} viz={data.viz} locale={locale} baseCurrency={baseCurrency} compact />
      <p className="rec-report-foot">
        <span className="muted">{t('filtered')}</span>
        <Link href={`/app/crm/reports/custom/${data.reportId}`} className="record-summary-more" data-testid="record-report-card-open">
          {t('open')}
        </Link>
      </p>
    </div>
  );
}
