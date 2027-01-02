/**
 * La ruta de chats bloqueados, igual en Lines (/api/groups/chat-lock) y en Inbox (/api/inbox/chat-lock). Cada app
 * pasa quién es la persona, el workspace del chat y cómo filtrar los ids a los chats que la persona ve.
 *
 * GET: { hasPin, count, unlocked }.
 * POST { action }:
 * - setPin { pin, current? }: pone o cambia el PIN (4 a 12 dígitos; para cambiarlo, el actual).
 * - unlock { pin }: abre "Chats bloqueados" en este navegador (cookie httpOnly, lib/chat-lock.ts UNLOCK_MS).
 * - verify { pin }: solo compara el PIN (el bloqueo de pantalla); no abre la carpeta.
 * - relock: la cierra.
 * - lock { ids } / unlockChats { ids }: bloquea o desbloquea chats. Bloquear pide PIN puesto; desbloquear, la
 *   carpeta abierta.
 * - reset: "Olvidé el PIN": desbloquea todo y borra el PIN.
 * Server-only.
 */
import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import {
  CHAT_LOCK_COOKIE,
  ChatLockError,
  MAX_LOCK_IDS,
  closeUnlock,
  hasPin,
  isUnlocked,
  lockState,
  openUnlock,
  resetPin,
  setChatsLocked,
  setPin,
  verifyPin,
  type LockApp,
} from './chat-lock';

export interface ChatLockCtx {
  app: LockApp;
  personId: string;
  ws: string;
  /** Los ids que la persona puede ver (y bloquear), con los del mismo chat en otras líneas si los hay. */
  visibleIds: (ids: string[]) => Promise<string[]>;
}

function err(status: number, error: string): NextResponse {
  return NextResponse.json({ error }, { status });
}

export async function unlockToken(): Promise<string | null> {
  try {
    return (await cookies()).get(CHAT_LOCK_COOKIE)?.value ?? null;
  } catch {
    return null;
  }
}

/** La carpeta está abierta en este navegador para la persona. */
export async function chatLockOpen(personId: string): Promise<boolean> {
  return isUnlocked(personId, await unlockToken());
}

/** El chat está bloqueado por la persona y la carpeta está cerrada en este navegador: no se abre (423). */
export async function chatLockBlocks(app: LockApp, personId: string, chatId: string): Promise<boolean> {
  const { isChatLocked } = await import('./chat-lock');
  if (!(await isChatLocked(app, personId, chatId))) return false;
  return !(await chatLockOpen(personId));
}

function idsOf(v: unknown): string[] {
  if (!Array.isArray(v)) return [];
  return v.filter((x): x is string => typeof x === 'string' && x.length > 0 && x.length <= 120).slice(0, MAX_LOCK_IDS);
}

export async function chatLockGet(ctx: ChatLockCtx): Promise<NextResponse> {
  return NextResponse.json(await lockState(ctx.app, ctx.personId, ctx.ws, await unlockToken()), { headers: { 'cache-control': 'private, no-store' } });
}

export async function chatLockPost(req: Request, ctx: ChatLockCtx): Promise<NextResponse> {
  const b = ((await req.json().catch(() => null)) ?? {}) as Record<string, unknown>;
  const action = typeof b.action === 'string' ? b.action : '';
  const pin = typeof b.pin === 'string' ? b.pin : '';
  try {
    switch (action) {
      case 'setPin': {
        await setPin(ctx.personId, pin, typeof b.current === 'string' ? b.current : undefined);
        return await withCookie(ctx, NextResponse.json({ ok: true }));
      }
      case 'unlock': {
        await verifyPin(ctx.personId, pin);
        return await withCookie(ctx, NextResponse.json({ ok: true }));
      }
      case 'verify': {
        // El bloqueo de pantalla (components/chat-lock/ScreenLock.tsx): solo compara el PIN, con los mismos intentos,
        // y no abre "Chats bloqueados".
        await verifyPin(ctx.personId, pin);
        return NextResponse.json({ ok: true });
      }
      case 'relock': {
        await closeUnlock(ctx.personId, await unlockToken());
        const res = NextResponse.json({ ok: true });
        res.cookies.set(CHAT_LOCK_COOKIE, '', { httpOnly: true, sameSite: 'lax', path: '/', maxAge: 0, secure: process.env.NODE_ENV === 'production' });
        return res;
      }
      case 'lock':
      case 'unlockChats': {
        const ids = idsOf(b.ids);
        if (!ids.length) return err(400, 'no_ids');
        const on = action === 'lock';
        if (on && !(await hasPin(ctx.personId))) return err(409, 'no_pin');
        if (!on && !(await chatLockOpen(ctx.personId))) return err(423, 'locked');
        const visible = await ctx.visibleIds(ids);
        const changed = await setChatsLocked(ctx.app, ctx.ws, ctx.personId, visible, on);
        return NextResponse.json({ updated: changed, ids: visible });
      }
      case 'reset': {
        const n = await resetPin(ctx.personId);
        const res = NextResponse.json({ ok: true, unlocked: n });
        res.cookies.set(CHAT_LOCK_COOKIE, '', { httpOnly: true, sameSite: 'lax', path: '/', maxAge: 0, secure: process.env.NODE_ENV === 'production' });
        return res;
      }
      default:
        return err(400, 'invalid_action');
    }
  } catch (e) {
    if (e instanceof ChatLockError) return err(e.status, e.code);
    throw e;
  }
}

async function withCookie(ctx: ChatLockCtx, res: NextResponse): Promise<NextResponse> {
  const { token } = await openUnlock(ctx.personId);
  res.cookies.set(CHAT_LOCK_COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
    // Sin maxAge: se va al cerrar el navegador. El vencimiento de verdad es el del servidor (UNLOCK_MS, se corre con el uso).
    secure: process.env.NODE_ENV === 'production',
  });
  return res;
}
