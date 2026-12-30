'use client';

import { useCallback, useEffect, useState } from 'react';

/**
 * "Mostrar vistas previas" de los avisos de WhatsApp, como en WhatsApp Web (Ajustes › Notificaciones): apagado, el
 * aviso de un mensaje nuevo de Lines o de Inbox dice de qué chat es pero no muestra el texto. Es de este navegador,
 * como en WhatsApp Web: vive en localStorage y se le pasa al service worker (public/sw.js), que es quien arma el
 * aviso. El worker lo guarda en una caché propia que sobrevive a sus versiones nuevas. Solo cliente.
 */
export const PUSH_PREVIEWS_KEY = 'zs.wa.pushPreviews';

/** Prendido salvo que este navegador lo haya apagado ('off'). */
export function pushPreviewsOn(stored: string | null): boolean {
  return stored !== 'off';
}

function readPreviews(): boolean {
  try {
    return pushPreviewsOn(window.localStorage.getItem(PUSH_PREVIEWS_KEY));
  } catch {
    return true;
  }
}

/** Le pasa la preferencia al service worker de la suite, si hay uno. `hidden`: el texto que va en lugar del mensaje. */
export async function syncPushPreviews(previews: boolean, hidden: string): Promise<void> {
  try {
    if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
    const reg = await navigator.serviceWorker.getRegistration('/');
    const sw = reg?.active ?? reg?.waiting ?? reg?.installing;
    sw?.postMessage({ type: 'zs-push-prefs', previews, hidden: hidden.slice(0, 80) });
  } catch {
    // Sin service worker no hay avisos push: no hay nada que ocultar.
  }
}

/**
 * La preferencia en este navegador: [prendido, cambiar]. Al montar se la vuelve a pasar al service worker (por si
 * se instaló uno nuevo desde la última vez).
 */
export function usePushPreviews(hidden: string): [boolean, (on: boolean) => void] {
  const [on, setOn] = useState(true);
  useEffect(() => {
    const now = readPreviews();
    setOn(now);
    void syncPushPreviews(now, hidden);
    const sync = (e: StorageEvent) => {
      if (e.key === PUSH_PREVIEWS_KEY) setOn(readPreviews());
    };
    window.addEventListener('storage', sync);
    return () => window.removeEventListener('storage', sync);
  }, [hidden]);
  const set = useCallback(
    (next: boolean) => {
      setOn(next);
      try {
        if (next) window.localStorage.removeItem(PUSH_PREVIEWS_KEY);
        else window.localStorage.setItem(PUSH_PREVIEWS_KEY, 'off');
      } catch {
        // Sin almacenamiento (modo privado estricto): vale para esta visita.
      }
      void syncPushPreviews(next, hidden);
    },
    [hidden],
  );
  return [on, set];
}
