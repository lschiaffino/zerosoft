'use client';

import { useTranslations } from 'next-intl';
import TrackIcon from './TrackIcon';

/**
 * El número de un grupo, columna o fila cuando Display › Group totals es "Estimate" (como Linear): la suma de
 * estimaciones con el ícono de estimación, para que no se confunda con la cantidad de issues.
 */
export default function EstimateTotal({ value }: { value: number }) {
  const t = useTranslations('trackList');
  const n = Math.round(value * 100) / 100;
  return (
    <span className="track-estimate-total" title={t('estimateTotal', { n })} data-testid="track-estimate-total" data-value={n}>
      <TrackIcon name="estimate" size={10} />
      {n}
    </span>
  );
}
