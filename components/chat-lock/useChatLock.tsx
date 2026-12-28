'use client';

import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import PinDialog, { type PinMode } from './PinDialog';
import { CHAT_LOCK_CHANGED, chatLockAction, chatLockState, notifyChatLockChanged, type LockApp, type LockStateDto } from './chat-lock-client';

/**
 * Chats bloqueados en una lista (Lines o Inbox): el estado (si hay PIN, cuántos, si la carpeta está abierta), las
 * acciones y el modal del PIN, que se pone una vez en el árbol (`dialogs`).
 *
 * - lock(ids): sin PIN, primero lo pide (dos veces) y después bloquea.
 * - openFolder(): con la carpeta cerrada, pide el PIN; después llama a `onOpen`.
 * - unlockChats(ids): los saca de la carpeta (la carpeta tiene que estar abierta).
 * - relock(): cierra la carpeta en este navegador.
 */
export function useChatLock(app: LockApp, opts: { onOpen?: () => void; onReset?: () => void; lazy?: boolean } = {}) {
  const [state, setState] = useState<LockStateDto>({ hasPin: false, count: 0, unlocked: false });
  const [dialog, setDialog] = useState<PinMode | null>(null);
  const after = useRef<(() => void) | null>(null);
  const cancelRef = useRef<(() => void) | null>(null);
  const optsRef = useRef(opts);
  optsRef.current = opts;

  const refresh = useCallback(async () => {
    const s = await chatLockState(app);
    if (s) setState((cur) => (cur.hasPin === s.hasPin && cur.count === s.count && cur.unlocked === s.unlocked ? cur : s));
    return s;
  }, [app]);

  const lazy = Boolean(opts.lazy);
  useEffect(() => {
    // `lazy` (el chat abierto): el estado se pide recién al usar una acción.
    if (lazy) return;
    void refresh();
    const on = (e: Event) => {
      if ((e as CustomEvent<{ app: LockApp }>).detail?.app === app) void refresh();
    };
    window.addEventListener(CHAT_LOCK_CHANGED, on);
    return () => window.removeEventListener(CHAT_LOCK_CHANGED, on);
  }, [app, refresh, lazy]);

  const doLock = useCallback(
    async (ids: string[]): Promise<boolean> => {
      const r = await chatLockAction<{ updated: number; ids: string[] }>(app, { action: 'lock', ids });
      if (!r.ok) return false;
      notifyChatLockChanged(app);
      return true;
    },
    [app],
  );

  /** Bloquea; sin PIN, primero lo pide. Resuelve true si quedó bloqueado. */
  const lock = useCallback(
    (ids: string[]): Promise<boolean> =>
      new Promise((resolve) => {
        void (async () => {
          const s = (await refresh()) ?? state;
          if (s.hasPin) return resolve(await doLock(ids));
          // Poner el PIN abre la carpeta en el servidor (la cookie); acá solo se quería bloquear: se cierra de nuevo, y
          // la fila "Chats bloqueados" pide el PIN como siempre.
          after.current = () =>
            void chatLockAction(app, { action: 'relock' })
              .then(() => {
                setState((cur) => ({ ...cur, unlocked: false }));
                return doLock(ids);
              })
              .then(resolve);
          setDialog('set');
          // Si cierra el modal sin poner el PIN, no se bloquea nada.
          cancelRef.current = () => resolve(false);
        })();
      }),
    [app, doLock, refresh, state],
  );

  const unlockChats = useCallback(
    async (ids: string[]): Promise<boolean> => {
      const r = await chatLockAction(app, { action: 'unlockChats', ids });
      if (!r.ok) return false;
      notifyChatLockChanged(app);
      return true;
    },
    [app],
  );

  const openFolder = useCallback(async () => {
    const s = (await refresh()) ?? state;
    if (s.unlocked) return optsRef.current.onOpen?.();
    after.current = () => optsRef.current.onOpen?.();
    cancelRef.current = null;
    setDialog(s.hasPin ? 'unlock' : 'set');
  }, [refresh, state]);

  const relock = useCallback(async () => {
    await chatLockAction(app, { action: 'relock' });
    setState((cur) => ({ ...cur, unlocked: false }));
  }, [app]);

  const changePin = useCallback(() => {
    after.current = null;
    cancelRef.current = null;
    setDialog('change');
  }, []);

  const dialogs: ReactNode = (
    <PinDialog
      app={app}
      mode={dialog ?? 'unlock'}
      open={dialog !== null}
      onClose={() => {
        setDialog(null);
        after.current = null;
        cancelRef.current?.();
        cancelRef.current = null;
      }}
      onDone={(how) => {
        setDialog(null);
        cancelRef.current = null;
        const next = after.current;
        after.current = null;
        if (how === 'reset') {
          setState({ hasPin: false, count: 0, unlocked: false });
          optsRef.current.onReset?.();
          return;
        }
        setState((cur) => ({ ...cur, hasPin: true, unlocked: true }));
        next?.();
      }}
    />
  );

  return { state, refresh, lock, unlockChats, openFolder, relock, changePin, dialogs };
}
