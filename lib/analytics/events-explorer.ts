/**
 * Piezas puras de la pestaña Actividad: el pedido a /api/analytics/events con
 * sus filtros y el JSON crudo de un evento (para ver y copiar).
 */
import type { LiveEvent, PropertyFilter } from './types';

export interface ActivityFilters {
  event: string;
  filters: PropertyFilter[];
  /** ms, o null sin límite. */
  since: number | null;
  until: number | null;
}

export const EMPTY_ACTIVITY: ActivityFilters = { event: '', filters: [], since: null, until: null };

/** Cuántos filtros hay aplicados (para el contador del botón). */
export function activeFilterCount(f: ActivityFilters): number {
  return f.filters.length + (f.since != null ? 1 : 0) + (f.until != null ? 1 : 0);
}

/** URL del pedido de eventos con los filtros aplicados y el cursor que toque. */
export function activityUrl(projectId: string, f: ActivityFilters, cursor: Record<string, string> = {}): string {
  const sp = new URLSearchParams({ project: projectId, ...cursor });
  const event = f.event.trim();
  if (event && event !== '*') sp.set('event', event);
  if (f.filters.length) sp.set('filters', JSON.stringify(f.filters));
  if (f.since != null) sp.set('since', String(f.since));
  if (f.until != null) sp.set('until', String(f.until));
  return `/api/analytics/events?${sp}`;
}

/** Valor de un <input type="datetime-local"> (hora del navegador) en ms; null si está vacío o no es una fecha. */
export function localInputToMs(value: string): number | null {
  if (!value) return null;
  const ms = new Date(value).getTime();
  return Number.isFinite(ms) ? ms : null;
}

/** El evento como lo guardamos, con las columnas propias como propiedades ($browser, $os...). */
export function eventJson(e: LiveEvent): string {
  const extra: Record<string, unknown> = {};
  if (e.url) extra.$current_url = e.url;
  if (e.pathname) extra.$pathname = e.pathname;
  if (e.browser) extra.$browser = e.browser;
  if (e.os) extra.$os = e.os;
  if (e.device) extra.$device_type = e.device;
  if (e.country) extra.$geoip_country_code = e.country;
  return JSON.stringify(
    {
      id: e.id,
      event: e.event,
      distinct_id: e.distinctId,
      timestamp: new Date(e.ts).toISOString(),
      properties: { ...extra, ...e.properties },
    },
    null,
    2,
  );
}
