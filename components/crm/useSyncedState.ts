'use client';

import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react';

/**
 * Estado que arranca con lo que manda el servidor y vuelve a tomarlo cuando el
 * servidor manda otra cosa (un router.refresh porque otro admin cambió algo en
 * Ajustes, lib/crm-live.ts settingsSignature). Los cambios propios se
 * mantienen mientras el servidor no mande algo distinto de lo que ya mandó.
 */
export function useSyncedState<T>(initial: T): [T, Dispatch<SetStateAction<T>>] {
  const [state, setState] = useState(initial);
  // Lo último que mandó el servidor, serializado (se calcula recién cuando cambia la referencia).
  const seen = useRef<{ ref: T; json: string } | null>(null);
  useEffect(() => {
    if (seen.current?.ref === initial) return;
    const json = JSON.stringify(initial);
    const first = seen.current === null;
    const changed = !first && json !== seen.current!.json;
    seen.current = { ref: initial, json };
    if (changed) setState(initial);
  }, [initial]);
  return [state, setState];
}
