/**
 * Guardado de Notes al salir de la página (cerrar la pestaña, ir a otro sitio).
 *
 * El editor guarda con un debounce de 600 ms y, en el `pagehide`, entrega lo
 * pendiente. El camino normal espera a IndexedDB (la cola sin red) antes del
 * fetch, y esa espera ya no termina cuando la página se va: lo último tipeado
 * se perdía. Al salir, el PATCH sale en el mismo evento y con `keepalive`, que
 * el navegador completa aunque la página ya no exista.
 */

/** Tope de `keepalive`: el navegador rechaza cuerpos de más de 64 KiB en vuelo. */
export const KEEPALIVE_MAX_BYTES = 60_000;

export interface UnloadSaveInput {
  patch: Record<string, unknown>;
  /** `updated_at` del servidor que conoce la pestaña (o nada si no lo sabe). */
  base: string | undefined;
  /** Hay un PATCH propio de la nota todavía en vuelo. */
  inFlight: boolean;
}

export interface UnloadSaveRequest {
  body: string;
  keepalive: boolean;
}

/**
 * El pedido a mandar al salir. Con un guardado propio en vuelo no va la base:
 * ese PATCH la cambia en el servidor y este chocaría (409) contra lo propio,
 * justo lo que se quiere conservar.
 */
export function unloadSaveRequest({ patch, base, inFlight }: UnloadSaveInput): UnloadSaveRequest {
  const body = JSON.stringify(base && !inFlight ? { ...patch, base_updated_at: base } : patch);
  return { body, keepalive: new TextEncoder().encode(body).length <= KEEPALIVE_MAX_BYTES };
}

/*
 * ¿La página se está yendo? Se escucha al cargar el módulo: así este listener
 * corre antes que el pagehide del editor (que entrega el guardado pendiente),
 * sea cual sea el orden en que se montaron los componentes. Si la página
 * vuelve del bfcache, se retoma el camino normal.
 */
let leaving = false;
if (typeof window !== 'undefined') {
  window.addEventListener('pagehide', () => {
    leaving = true;
  });
  window.addEventListener('pageshow', (e) => {
    if (e.persisted) leaving = false;
  });
}

export function pageLeaving(): boolean {
  return leaving;
}
