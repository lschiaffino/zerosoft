'use client';

import { useTranslations } from 'next-intl';
import { sortColumn } from '@/lib/crm-list-sort';

interface ThenBySelectProps {
  /** El primer orden (`?sort=`). */
  sort: string;
  /** El "después por" actual ('' = ninguno). */
  value: string;
  /** Las mismas opciones que "Ordenar por". */
  options: Array<{ value: string; label: string }>;
  onChange: (value: string | undefined) => void;
  testId?: string;
}

/**
 * "Después por" de las tablas de contactos y empresas (el de deals está en
 * DealsFilters): solo aparece si el primer orden deja empates, y ofrece las
 * otras columnas (ni la misma ni la fecha de creación).
 */
export default function ThenBySelect({ sort, value, options, onChange, testId }: ThenBySelectProps) {
  const t = useTranslations('crm');
  if (sortColumn(sort) === 'created') return null;
  return (
    <select
      className="filter-select filter-sort filter-sort2"
      value={value}
      onChange={(e) => onChange(e.target.value || undefined)}
      aria-label={t('listSort.thenBy')}
      data-testid={testId}
    >
      <option value="">{t('listSort.thenByNone')}</option>
      {options
        .filter((o) => sortColumn(o.value) !== 'created' && sortColumn(o.value) !== sortColumn(sort))
        .map((o) => (
          <option key={o.value} value={o.value}>
            {t('listSort.thenByOption', { label: o.label })}
          </option>
        ))}
    </select>
  );
}
