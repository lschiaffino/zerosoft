'use client';

import { useEffect, useRef } from 'react';
import { useRouter } from '@/i18n/navigation';
import { labelsChanged, liveActions, liveShared as shared, nextLiveRequest } from './crmLiveShared';

/** Cada cuánto se sondea con la pestaña visible (como Track: sin websockets en el stack). */
export const CRM_LIVE_INTERVAL_MS = 5000;
/** Páginas sin tabla ni ficha en vivo: solo los nombres de propiedades y opciones, más espaciado. */
export const CRM_SETTINGS_INTERVAL_MS = 15000;

export type CrmLiveTarget =
  | { list: 'contacts' | 'companies' | 'deals' | 'leads' | 'tickets'; ids?: string[]; pipelineId?: string }
  /** Ficha o vista previa; `object` es un registro de un objeto propio. */
  | { record: { kind: 'contact' | 'company' | 'deal' | 'lead' | 'ticket' | 'object'; id: string } }
  /** Listado de un objeto propio (su id): las filas en pantalla. */
  | { object: string; ids?: string[] }
  /** Índice de Tareas: las filas en pantalla. */
  | { tasks: true; ids?: string[] }
  /** Página de una lista (estática o dinámica). */
  | { crmList: string }
  | { settings: true }
  /** Ajustes › Datos abierto: lo de cada panel, cada CRM_SETTINGS_INTERVAL_MS (trae también los nombres). */
  | { data: true };

/**
 * CRM en vivo: sondea POST /api/crm/live y, cuando la firma cambia (un
 * compañero cambió algo que esta persona ve), llama a `onChange`. Por defecto
 * recarga la página del servidor (router.refresh), que vuelve a pedir todo con
 * el alcance de siempre; la vista previa pasa su propia recarga. La primera
 * firma solo se guarda. Pausado con la pestaña oculta; vuelve al enfocarla.
 *
 * `onGone`: la ficha que se veía dejó de estar (la ruta responde 404, igual si
 * otra persona la borró que si ya no está en su alcance) y la vista avisa en
 * vez de recargar a un 404. Deja de sondear.
 *
 * Cada respuesta trae también `labels`, la firma de los nombres propios de las
 * propiedades y de sus opciones (Ajustes › Datos). Si cambió, se recarga el
 * layout del CRM para que la página tome los nombres nuevos, también en las
 * vistas que pasan su propio `onChange`: con `opts.refresh` (por defecto
 * router.refresh), así un board espera a que termine un arrastre.
 *
 * `{ settings: true }` (el layout del CRM) sondea solo eso, cada
 * CRM_SETTINGS_INTERVAL_MS y solo cuando la página no tiene una tabla o una
 * ficha en vivo, que ya lo traen.
 */
export function useCrmLive(
  target: CrmLiveTarget | null,
  onChange?: () => void,
  opts: { enabled?: boolean; onGone?: () => void; refresh?: () => void } = {},
): void {
  const router = useRouter();
  const enabled = opts.enabled ?? true;
  const settingsOnly = !!target && 'settings' in target;
  const slow = settingsOnly || (!!target && 'data' in target);
  const onChangeRef = useRef<() => void>(() => router.refresh());
  onChangeRef.current = onChange ?? (() => router.refresh());
  const refreshRef = useRef<() => void>(() => router.refresh());
  refreshRef.current = opts.refresh ?? (() => router.refresh());
  // La recarga por nombres ya es la de la vista: sin onChange propio, o el mismo que opts.refresh.
  const refreshIsChangeRef = useRef(true);
  refreshIsChangeRef.current = !onChange || onChange === opts.refresh;
  const onGoneRef = useRef(opts.onGone);
  onGoneRef.current = opts.onGone;
  // Más de 500 filas (un board grande): se firman las primeras y el resto cuenta por cantidad (lib/crm-live.ts).
  const key = target ? JSON.stringify(('list' in target || 'object' in target) && target.ids ? { ...target, ids: target.ids.slice(0, 500) } : target) : '';

  // Una tabla o ficha en la página, sondeando o pausada (board en medio de un arrastre): el sondeo de
  // solo ajustes espera; cuando vuelve, su primera respuesta trae los nombres.
  useEffect(() => {
    if (!key || settingsOnly) return;
    shared.active += 1;
    return () => {
      shared.active -= 1;
    };
  }, [key, settingsOnly]);

  useEffect(() => {
    if (!key || !enabled) return;
    let last: string | null = null;
    let alive = true;
    let busy = false;
    let timer = 0;
    const tick = async () => {
      // Sin red no se sondea (y el modo offline nunca lo encola: lib/offline-queue.ts NEVER_QUEUE).
      if (!alive || busy || document.visibilityState !== 'visible' || !navigator.onLine) return;
      if (settingsOnly && shared.active > 0) return;
      busy = true;
      const request = nextLiveRequest();
      try {
        const res = await fetch('/api/crm/live', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: key });
        if (!alive) return;
        if (res.status === 404 && last !== null && onGoneRef.current) {
          alive = false;
          window.clearInterval(timer);
          onGoneRef.current();
          return;
        }
        if (!res.ok) return;
        const data = (await res.json()) as { sig?: string; labels?: string };
        if (!alive) return;
        const renamed = labelsChanged(data.labels, request);
        const sig = settingsOnly ? undefined : data.sig;
        const act = liveActions({ renamed, dataChanged: !!sig && last !== null && sig !== last, refreshIsChange: refreshIsChangeRef.current });
        if (act.refresh) refreshRef.current();
        if (act.change) onChangeRef.current();
        if (sig) last = sig;
      } catch {
        // Sin red: se reintenta en la próxima vuelta.
      } finally {
        busy = false;
      }
    };
    void tick();
    timer = window.setInterval(() => void tick(), slow ? CRM_SETTINGS_INTERVAL_MS : CRM_LIVE_INTERVAL_MS);
    const onVisible = () => void tick();
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', onVisible);
    return () => {
      alive = false;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', onVisible);
    };
  }, [key, enabled, settingsOnly, slow]);
}
