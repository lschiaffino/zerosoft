'use client';

import { useEffect } from 'react';
import { useLocale } from 'next-intl';
import { safeStorage } from '@/lib/offline-apps';
import { OFFLINE_IDENTITY_KEY } from '@/lib/docs-offline';
import { downloadTrackOffline, readTrackOffline, trackOfflineDue, writeTrackOffline } from '@/lib/track-offline-client';

/**
 * Track entero al día en este dispositivo: con "mantener al día" prendido
 * (Ajustes › Sin conexión), al abrir Track con red y si pasaron 12 horas,
 * vuelve a guardar todo en segundo plano, cuando el navegador está libre.
 */
export default function TrackOfflineSync() {
  const locale = useLocale();
  useEffect(() => {
    const store = safeStorage();
    let owner = '';
    try {
      owner = store?.getItem(OFFLINE_IDENTITY_KEY) ?? '';
    } catch {
      owner = '';
    }
    if (!owner || !navigator.onLine || !('serviceWorker' in navigator)) return;
    if (!trackOfflineDue(readTrackOffline(store, owner), Date.now())) return;
    const ctrl = new AbortController();
    const start = () => {
      // Se anota antes: dos pestañas abiertas no bajan todo dos veces.
      writeTrackOffline(store, owner, { at: Date.now() });
      void downloadTrackOffline({ owner, locale, signal: ctrl.signal }).then((res) => {
        // No se pudo (o se salió de Track a mitad): que lo intente la próxima vez que se abra Track.
        if (!res.ok) writeTrackOffline(store, owner, { at: null });
      });
    };
    const idle = (window as Window & { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number }).requestIdleCallback;
    const timer = idle ? null : window.setTimeout(start, 5_000);
    const handle = idle ? idle(start, { timeout: 15_000 }) : null;
    return () => {
      ctrl.abort();
      if (timer) window.clearTimeout(timer);
      if (handle != null) (window as Window & { cancelIdleCallback?: (h: number) => void }).cancelIdleCallback?.(handle);
    };
  }, [locale]);
  return null;
}
