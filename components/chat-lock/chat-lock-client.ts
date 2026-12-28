/**
 * Chats bloqueados del lado del navegador, igual para Lines e Inbox: la ruta de cada app (lib/chat-lock-http.ts).
 */
export type LockApp = 'lines' | 'inbox';

export interface LockStateDto {
  hasPin: boolean;
  count: number;
  unlocked: boolean;
}

export type LockResult<T = Record<string, unknown>> = { ok: true; data: T } | { ok: false; error: string; status: number };

export function chatLockUrl(app: LockApp): string {
  return app === 'lines' ? '/api/groups/chat-lock' : '/api/inbox/chat-lock';
}

export async function chatLockAction<T = Record<string, unknown>>(app: LockApp, body: Record<string, unknown>): Promise<LockResult<T>> {
  try {
    const r = await fetch(chatLockUrl(app), {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
    const data = (await r.json().catch(() => ({}))) as T & { error?: string };
    if (!r.ok) return { ok: false, error: data?.error || 'error', status: r.status };
    return { ok: true, data };
  } catch {
    return { ok: false, error: 'network', status: 0 };
  }
}

export async function chatLockState(app: LockApp): Promise<LockStateDto | null> {
  try {
    const r = await fetch(chatLockUrl(app), { credentials: 'same-origin', cache: 'no-store' });
    if (!r.ok) return null;
    return (await r.json()) as LockStateDto;
  } catch {
    return null;
  }
}

/** Aviso entre la lista y el chat abierto de que cambió qué está bloqueado (o se abrió o cerró la carpeta). */
export const CHAT_LOCK_CHANGED = 'zs:chat-lock-changed';

export function notifyChatLockChanged(app: LockApp): void {
  window.dispatchEvent(new CustomEvent(CHAT_LOCK_CHANGED, { detail: { app } }));
}
