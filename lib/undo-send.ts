/**
 * Deshacer envío (Lines e Inbox, WhatsApp y email): con el ajuste prendido
 * (Ajustes › Visualización, `undoSend` en lib/chat-display.ts), lo que se
 * manda espera unos segundos antes de salir. Mientras espera, la barra arriba
 * del campo de escribir (components/chat-style/UndoSendBar.tsx) cuenta los
 * segundos y tiene Deshacer: el mensaje no sale y el texto vuelve al campo.
 *
 * Puro del lado del cliente (sin React): el composer pide `holdSend` y sigue
 * con el envío de siempre si la promesa da `true`. Lo que espera vive fuera
 * del componente: si la persona abre otro chat, el mensaje sale igual a su
 * hora. Cerrar o recargar la pestaña con algo esperando pide confirmación.
 */

import type { ChatDisplay } from './chat-display';

export interface HeldSend {
  id: string;
  /** App y chat (`lines:<id>`, `inbox:<id>`): la barra de ese chat lo muestra. */
  scope: string;
  /** Cuándo sale (ms desde epoch). */
  until: number;
}

/** Los segundos del ajuste, en ms (0 = apagado). */
export function undoSendMs(pref: ChatDisplay['undoSend'] | undefined): number {
  const s = Number(pref);
  return Number.isFinite(s) && s > 0 ? Math.min(60, s) * 1000 : 0;
}

interface Entry {
  item: HeldSend;
  resolve: (go: boolean) => void;
  timer: ReturnType<typeof setTimeout>;
}

const held = new Map<string, Entry>();
const listeners = new Set<() => void>();
let snapshot: HeldSend[] = [];

function warnOnLeave(e: BeforeUnloadEvent) {
  e.preventDefault();
  e.returnValue = '';
}

function changed() {
  snapshot = [...held.values()].map((e) => e.item);
  if (typeof window !== 'undefined') {
    if (held.size) window.addEventListener('beforeunload', warnOnLeave);
    else window.removeEventListener('beforeunload', warnOnLeave);
  }
  for (const fn of [...listeners]) fn();
}

function settle(id: string, go: boolean): boolean {
  const e = held.get(id);
  if (!e) return false;
  clearTimeout(e.timer);
  held.delete(id);
  changed();
  e.resolve(go);
  return true;
}

/**
 * Espera `ms` antes de dejar salir el envío `id`. `true`: sale (se cumplió el
 * tiempo o se pidió mandarlo ya); `false`: se deshizo. Con `ms` 0 sale ya.
 */
export function holdSend(id: string, scope: string, ms: number, now = Date.now()): Promise<boolean> {
  if (!(ms > 0)) return Promise.resolve(true);
  settle(id, true);
  return new Promise<boolean>((resolve) => {
    const timer = setTimeout(() => settle(id, true), ms);
    held.set(id, { item: { id, scope, until: now + ms }, resolve, timer });
    changed();
  });
}

/** Deshacer: el envío no sale. `false` si ya había salido. */
export const undoHeldSend = (id: string): boolean => settle(id, false);

/** Mandar ya, sin esperar lo que falta. */
export const releaseHeldSend = (id: string): boolean => settle(id, true);

/** Lo que espera en un chat, del más viejo al más nuevo. */
export function heldSends(scope?: string): HeldSend[] {
  return scope === undefined ? snapshot : snapshot.filter((h) => h.scope === scope);
}

/** Para useSyncExternalStore: la lista cambia de identidad solo cuando cambia algo. */
export const heldSnapshot = (): HeldSend[] => snapshot;

export function subscribeHeld(fn: () => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}
