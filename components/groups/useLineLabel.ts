'use client';

import { useCallback, useMemo } from 'react';
import { useTranslations } from 'next-intl';
import { lineLabelText, type LineLabelWords, type LineLike } from '@/lib/line-label';

/** Las palabras de lib/line-label.ts en el idioma de quien mira ("Línea nueva", "Sin conectar"). */
export function useLineLabelWords(): LineLabelWords {
  const t = useTranslations('groups.lines');
  return useMemo(() => ({ unnamed: t('unnamedLine'), unconnected: t('notConnected') }), [t]);
}

/** El nombre de una línea en una cadena, igual en toda la app (lib/line-label.ts): "Lauta ···3736", el teléfono o "Sin conectar". */
export function useLineLabel(): (line: LineLike) => string {
  const words = useLineLabelWords();
  return useCallback((line: LineLike) => lineLabelText(line, words), [words]);
}
