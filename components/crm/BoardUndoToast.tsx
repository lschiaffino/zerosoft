'use client';

import { useEffect, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { BOARD_UNDO_MS } from '@/lib/crm-board-undo';

/** Último movimiento entre dos etapas abiertas de un board de leads o tickets. */
export interface BoardUndo {
  itemId: string;
  /** "X moved to Y": el texto del toast. */
  label: string;
  fromStageId: string;
  /** Posición que tenía la tarjeta en la columna de origen (en pantalla). */
  fromIndex: number;
  /** Su `position` guardada: deshacer la repone, así sigue en su lugar al recargar. */
  fromPosition: number;
  at: number;
}

function isTypingTarget(el: EventTarget | null): boolean {
  const node = el as HTMLElement | null;
  if (!node || typeof node.closest !== 'function') return false;
  // El <select> "Mover a" de la card no cuenta: el foco queda ahí después de mover.
  return node.isContentEditable || Boolean(node.closest('input, textarea, [contenteditable="true"]'));
}

function hasOpenModal(): boolean {
  return Array.from(document.querySelectorAll<HTMLElement>('[role="dialog"][aria-modal="true"], [role="alertdialog"]')).some(
    (el) => !(el instanceof HTMLDialogElement && !el.open) && el.getClientRects().length > 0,
  );
}

/**
 * Estado del toast "Deshacer": se va solo a los BOARD_UNDO_MS y, mientras está,
 * ⌘Z / Ctrl+Z (fuera de los campos y de los diálogos) llama a `onUndo`.
 */
export function useBoardUndo(onUndo: (u: BoardUndo) => void) {
  const [undo, setUndo] = useState<BoardUndo | null>(null);
  const onUndoRef = useRef(onUndo);
  onUndoRef.current = onUndo;

  useEffect(() => {
    if (!undo) return;
    const at = undo.at;
    const timer = window.setTimeout(() => setUndo((u) => (u?.at === at ? null : u)), BOARD_UNDO_MS);
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || !(e.metaKey || e.ctrlKey) || e.shiftKey || e.altKey || e.key.toLowerCase() !== 'z') return;
      if (isTypingTarget(e.target) || hasOpenModal()) return;
      e.preventDefault();
      setUndo(null);
      onUndoRef.current(undo);
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('keydown', onKey);
    };
  }, [undo]);

  return { undo, setUndo };
}

/** El toast, con los mismos textos y estilos que el del board de deals. */
export function BoardUndoToast({ undo, onUndo, onDismiss }: { undo: BoardUndo | null; onUndo: (u: BoardUndo) => void; onDismiss: () => void }) {
  const t = useTranslations('crm');
  return (
    <div className="ui-toasts kb-undo-toasts" role="status" aria-live="polite">
      {undo && (
        <div className="ui-toast" data-testid="board-undo-toast">
          <span>{undo.label}</span>
          <button type="button" className="ui-toast-action" onClick={() => onUndo(undo)} aria-keyshortcuts="Meta+Z Control+Z" data-testid="board-undo">
            {t('deals.undoMove.action')}
          </button>
          <button type="button" className="ui-toast-action kb-undo-close" onClick={onDismiss} aria-label={t('deals.undoMove.dismiss')}>
            ×
          </button>
        </div>
      )}
    </div>
  );
}
