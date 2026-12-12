import { getTranslations } from 'next-intl/server';
import { ACTIVITY_DATE_COLUMNS, ACTIVITY_DATE_FIELDS, formatActivityDate, type ActivityDates } from '@/lib/crm-activity-dates';

interface ActivityDateFactsProps {
  /** Solo las tres fechas (`pickActivityDates(row)`), no la fila entera. */
  record: ActivityDates;
  locale: string;
}

/** Filas del resumen de un registro: última actividad, último contacto y próxima actividad. */
export default async function ActivityDateFacts({ record, locale }: ActivityDateFactsProps) {
  const t = await getTranslations({ locale, namespace: 'crm' });
  return (
    <>
      {ACTIVITY_DATE_FIELDS.map((field) => {
        const raw = record[ACTIVITY_DATE_COLUMNS[field] as keyof typeof record];
        return (
          <div key={field}>
            <dt>{t(`activityDates.${field}`)}</dt>
            <dd className="num">{formatActivityDate(raw, locale) || '—'}</dd>
          </div>
        );
      })}
    </>
  );
}
