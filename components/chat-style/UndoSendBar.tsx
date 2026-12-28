'use client';

import { useEffect, useState, useSyncExternalStore } from 'react';
import { useTranslations } from 'next-intl';
import { heldSnapshot, releaseHeldSend, subscribeHeld, undoHeldSend, type HeldSend } from '@/lib/undo-send';

const EMPTY: HeldSend[] = [];

/**
 * Deshacer envío (lib/undo-send.ts): arriba del campo de escribir de un chat
 * de Lines o de Inbox, lo último que espera para salir, con los segundos que
 * faltan, Deshacer y Enviar ya. Ctrl/⌘+Z con el campo vacío también deshace.
 * Esc con el foco en la barra la cierra: el mensaje sale ya (como Enviar ya)
 * y el foco vuelve al campo.
 */
export default function UndoSendBar({ scope, onUndone }: { scope: string; onUndone?: () => void }) {
  const t = useTranslations('inboxWa.undoSend');
  const all = useSyncExternalStore(subscribeHeld, heldSnapshot, () => EMPTY);
  const mine = all.filter((h) => h.scope === scope);
  const last = mine[mine.length - 1];
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!last) return;
    setNow(Date.now());
    const id = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(id);
  }, [last]);
  useEffect(() => {
    if (!last) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() !== 'z' || !(e.metaKey || e.ctrlKey) || e.shiftKey || e.altKey) return;
      const el = e.target as HTMLElement | null;
      const field = el && (el.tagName === 'TEXTAREA' || el.tagName === 'INPUT' || el.isContentEditable);
      // En un campo con texto que se puede editar, Ctrl+Z es deshacer lo escrito.
      if (field && !(el as HTMLTextAreaElement).readOnly && ((el as HTMLTextAreaElement).value ?? el.textContent ?? '') !== '') return;
      e.preventDefault();
      if (undoHeldSend(last.id)) onUndone?.();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [last, onUndone]);
  if (!last) return null;
  const left = Math.max(1, Math.ceil((last.until - now) / 1000));
  return (
    <div
      className="wa-undo-send"
      role="status"
      data-testid="undo-send-bar"
      data-count={mine.length}
      onKeyDown={(e) => {
        if (e.key !== 'Escape') return;
        e.preventDefault();
        e.stopPropagation();
        if (releaseHeldSend(last.id)) onUndone?.();
      }}
    >
      <span className="wa-undo-send-text">{t('in', { n: left })}</span>
      <span className="wa-undo-send-actions">
        <button type="button" className="btn btn-ghost btn-sm" data-testid="undo-send-now" onClick={() => releaseHeldSend(last.id)}>
          {t('now')}
        </button>
        <button
          type="button"
          className="btn btn-secondary btn-sm"
          data-testid="undo-send"
          onClick={() => {
            if (undoHeldSend(last.id)) onUndone?.();
          }}
        >
          {t('undo')}
        </button>
      </span>
    </div>
  );
}
