'use client';

import { useMemo } from 'react';
import { useTranslations } from 'next-intl';
import { labelUnnamedLids } from '@/lib/wa-compose-mentions';

/** Sin participantes por lid (una referencia fija). Archivo aparte de components/groups/ui.tsx: Inbox lo usa y solo lee 'inboxWa'. */
const NONE: ReadonlyArray<{ lid: string; name: string }> = [];

/**
 * Los participantes por lid de un grupo (Lines e Inbox) con nombre para todos: quien no tiene ninguno conocido pasa a
 * "Miembro 1", "Miembro 2"... (labelUnnamedLids), así se elige en la lista del "@" y su mención se lee igual en la
 * burbuja. `others`: los nombres de los miembros por teléfono (una etiqueta nunca repite uno).
 */
export function useNamedLidMembers<T extends { lid: string; name: string }>(list: ReadonlyArray<T> | undefined, others?: ReadonlyArray<{ name: string }>): T[] {
  const tw = useTranslations('inboxWa');
  return useMemo(
    () =>
      labelUnnamedLids(
        list ?? (NONE as ReadonlyArray<T>),
        (n) => tw('mentionUnnamed', { n }),
        (others ?? []).map((m) => m.name),
      ),
    [list, others, tw],
  );
}
