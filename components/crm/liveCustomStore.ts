'use client';

import { useSyncExternalStore } from 'react';

/**
 * Propiedades personalizadas guardadas desde la última lectura, por registro
 * (el endpoint de su PATCH). La ficha tiene un PropertiesPanel por tarjeta:
 * cuando una cambia la controladora de una regla condicional, las demás
 * muestran u ocultan su dependiente al instante, sin esperar a que la página
 * se vuelva a leer.
 */
const store = new Map<string, Record<string, unknown>>();
const listeners = new Set<() => void>();
const EMPTY: Record<string, unknown> = {};

function emit() {
  for (const l of listeners) l();
}

export function publishCustom(endpoint: string, values: Record<string, unknown>) {
  store.set(endpoint, { ...(store.get(endpoint) ?? {}), ...values });
  emit();
}

/** Ya llegó la lectura nueva: lo que coincide con ella sobra. */
export function settleCustom(endpoint: string, fresh: Record<string, unknown>) {
  const cur = store.get(endpoint);
  if (!cur) return;
  const next: Record<string, unknown> = {};
  let changed = false;
  for (const [k, v] of Object.entries(cur)) {
    if (JSON.stringify(v ?? null) === JSON.stringify(fresh[k] ?? null)) changed = true;
    else next[k] = v;
  }
  if (!changed) return;
  if (Object.keys(next).length) store.set(endpoint, next);
  else store.delete(endpoint);
  emit();
}

function subscribe(l: () => void) {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
}

export function useLiveCustom(endpoint: string): Record<string, unknown> {
  return useSyncExternalStore(
    subscribe,
    () => store.get(endpoint) ?? EMPTY,
    () => EMPTY,
  );
}
