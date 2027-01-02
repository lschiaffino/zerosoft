/**
 * Bloqueo de pantalla de Lines e Inbox, como "Bloqueo de la app" de WhatsApp Web (Ajustes › Privacidad): con el
 * ajuste prendido (lib/chat-display.ts `screenLock`), después de unos minutos sin usar la app, o a pedido (el botón
 * del candado o Ctrl+Alt+L), la pantalla se tapa y pide el PIN de los chats bloqueados (lib/chat-lock.ts).
 *
 * Es de este navegador, como en WhatsApp Web: tapa la pantalla, no cifra nada. El estado vive en una cookie
 * (SCREEN_LOCK_COOKIE) que comparten las pestañas y que lee el layout del servidor, así una página recargada, o
 * abierta después de un rato sin uso, sale tapada de entrada:
 * - 'L': bloqueada;
 * - un número: la última vez que se usó la app (milisegundos), anotada cada ACTIVE_WRITE_MS como mucho.
 *
 * Puro: lo usan el componente, los layouts y los tests.
 */
import type { ChatDisplay } from '@/lib/chat-display';

export const SCREEN_LOCK_COOKIE = 'zs_screen_lock';
/** "Bloquear ahora" desde cualquier botón de la app. */
export const LOCK_NOW_EVENT = 'zs:screen-lock-now';
/** Cada cuánto se mira si pasó el tiempo (y si otra pestaña bloqueó o desbloqueó). */
export const TICK_MS = 2_000;
/** Cada cuánto se anota el uso como mucho. */
export const ACTIVE_WRITE_MS = 5_000;
const COOKIE_DAYS = 30;

export type LockCookie = { locked: true } | { locked: false; at: number | null };

/** Minutos sin usar la app hasta bloquear, en milisegundos, o null con el ajuste apagado. */
export function idleMs(setting: ChatDisplay['screenLock']): number | null {
  if (setting === 'off') return null;
  const min = Number(setting);
  return Number.isFinite(min) && min > 0 ? min * 60_000 : null;
}

/** Pasó el tiempo sin usar la app. Sin marca, o con una del futuro (otro reloj), no. */
export function idleExpired(lastActive: number | null, now: number, setting: ChatDisplay['screenLock']): boolean {
  const ms = idleMs(setting);
  if (ms === null || lastActive === null) return false;
  if (!Number.isFinite(lastActive) || lastActive <= 0 || lastActive > now) return false;
  return now - lastActive >= ms;
}

export function parseLockCookie(value: string | null | undefined): LockCookie {
  if (value === 'L') return { locked: true };
  const at = value && /^\d{1,15}$/.test(value) ? Number(value) : null;
  return { locked: false, at };
}

/** Lo que ve el servidor al armar la página: tapada si quedó bloqueada o si pasó el tiempo desde el último uso. */
export function lockedAtLoad(value: string | null | undefined, setting: ChatDisplay['screenLock'], now = Date.now()): boolean {
  if (idleMs(setting) === null) return false;
  const c = parseLockCookie(value);
  return c.locked || idleExpired(c.at, now, setting);
}

/** La cookie, para document.cookie: 'L' (bloqueada) o la marca del último uso. */
export function lockCookieString(value: 'L' | number, secure: boolean): string {
  return `${SCREEN_LOCK_COOKIE}=${value === 'L' ? 'L' : Math.floor(value)}; Path=/; Max-Age=${COOKIE_DAYS * 86_400}; SameSite=Lax${secure ? '; Secure' : ''}`;
}

/** El valor de la cookie en un `document.cookie`. */
export function readLockCookie(cookieHeader: string): string | null {
  for (const part of cookieHeader.split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k === SCREEN_LOCK_COOKIE) return v.join('=');
  }
  return null;
}
