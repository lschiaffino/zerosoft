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
  const seen = useRef(JSON.stringify(initial));
  useEffect(() => {
    const next = JSON.stringify(initial);
    if (next === seen.current) return;
    seen.current = next;
    setState(initial);
  }, [initial]);
  return [state, setState];
}
