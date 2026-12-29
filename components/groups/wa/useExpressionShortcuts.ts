'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { ExpressionPanel } from './EmojiPicker';
import { useWaShortcuts } from './wa-shortcuts';

export type { ExpressionPanel };

/**
 * Qué hace un atajo del panel de expresiones (Ctrl+Alt+E, G o S, como WhatsApp Web) según cómo está el panel:
 * - `undefined`: nada, el campo no tiene esa pestaña (GIF y stickers no están al editar ni en una nota interna);
 * - `null`: lo cierra, ya estaba abierto en esa pestaña (el mismo atajo abre y cierra, como el botón);
 * - la pestaña: lo abre en ella, o salta a ella si estaba abierto en otra.
 */
export function nextExpression(
  open: boolean,
  shown: ExpressionPanel | null,
  asked: ExpressionPanel,
  has: { gifs: boolean; stickers: boolean },
): ExpressionPanel | null | undefined {
  if (asked !== 'emoji' && !has[asked]) return undefined;
  if (open && shown === asked) return null;
  return asked;
}

/**
 * Los atajos del panel de emojis, GIF y stickers en el campo del mensaje de Lines (components/groups/ChatThread.tsx)
 * y de Inbox (components/inbox/wa/WaComposer.tsx). Devuelve lo que va al EmojiPicker: la pestaña pedida, un aviso de
 * la pestaña que muestra y una `key` que cambia con cada atajo, para que abra en la pestaña nueva si ya estaba abierto.
 * Al cerrarse se olvida la pestaña pedida: el botón del emoji abre otra vez en la última que se usó.
 */
export function useExpressionShortcuts(
  open: boolean,
  setOpen: (open: boolean) => void,
  has: { gifs: boolean; stickers: boolean },
  enabled = true,
) {
  const [asked, setAsked] = useState<{ panel?: ExpressionPanel; n: number }>({ n: 0 });
  const shown = useRef<ExpressionPanel | null>(null);
  useEffect(() => {
    if (open) return;
    shown.current = null;
    setAsked((a) => (a.panel ? { n: a.n } : a));
  }, [open]);
  const run = (panel: ExpressionPanel) => {
    const next = nextExpression(open, shown.current, panel, has);
    if (next === undefined) return;
    if (next === null) {
      setOpen(false);
      return;
    }
    shown.current = next;
    setAsked((a) => ({ panel: next, n: a.n + 1 }));
    setOpen(true);
  };
  useWaShortcuts({ emoji: () => run('emoji'), gifs: () => run('gifs'), stickers: () => run('stickers') }, enabled);
  const onPanelChange = useCallback((panel: ExpressionPanel) => {
    shown.current = panel;
  }, []);
  return { key: `expr-${asked.n}`, initialPanel: asked.panel, onPanelChange };
}
