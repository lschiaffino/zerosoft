'use client';

import { useEffect, useRef, useState } from 'react';
import { TRACK_RENAME_ISSUE } from './trackEvents';

/**
 * Renombrar en el lugar (R o ⌘K › Rename sobre una fila o tarjeta): la vista
 * que tiene el issue escucha el pedido y muestra el campo en vez del título.
 * Devuelve el id que se está renombrando y cómo terminar.
 */
export function useRenameTarget(ids: readonly string[]): [string | null, () => void] {
  const [renaming, setRenaming] = useState<string | null>(null);
  const idsRef = useRef(ids);
  idsRef.current = ids;
  useEffect(() => {
    const onRename = (e: Event) => {
      const id = (e as CustomEvent<{ id: string }>).detail?.id;
      if (id && idsRef.current.includes(id)) setRenaming(id);
    };
    window.addEventListener(TRACK_RENAME_ISSUE, onRename);
    return () => window.removeEventListener(TRACK_RENAME_ISSUE, onRename);
  }, []);
  return [renaming, () => setRenaming(null)];
}

/** Pide renombrar un issue a la vista que lo muestre. */
export function requestRename(id: string): void {
  window.dispatchEvent(new CustomEvent(TRACK_RENAME_ISSUE, { detail: { id } }));
}

/**
 * Campo del título en el lugar: Enter o salir guarda (si cambió), Esc
 * descarta. Los atajos de la lista no se disparan mientras se escribe.
 */
export function InlineTitleEdit({
  value,
  label,
  className,
  onSave,
  onDone,
}: {
  value: string;
  label: string;
  className?: string;
  onSave: (title: string) => void;
  onDone: () => void;
}) {
  const [draft, setDraft] = useState(value);
  const ref = useRef<HTMLInputElement>(null);
  const done = useRef(false);
  const openedAt = useRef(0);
  useEffect(() => {
    openedAt.current = Date.now();
    const el = ref.current;
    if (!el) return;
    el.focus();
    el.select();
  }, []);
  const finish = (save: boolean) => {
    if (done.current) return;
    done.current = true;
    const next = draft.replace(/\s+/g, ' ').trim();
    if (save && next && next !== value) onSave(next);
    onDone();
  };
  return (
    <input
      ref={ref}
      className={`track-inline-title-input${className ? ` ${className}` : ''}`}
      value={draft}
      maxLength={500}
      aria-label={label}
      onChange={(e) => setDraft(e.target.value)}
      onClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
      }}
      onMouseDown={(e) => e.stopPropagation()}
      onDragStart={(e) => {
        e.preventDefault();
        e.stopPropagation();
      }}
      onBlur={(e) => {
        // Abierto desde ⌘K: la paleta, al cerrarse, devuelve el foco a lo que lo tenía antes; el campo lo recupera.
        if (document.querySelector('.cmdk') || Date.now() - openedAt.current < 400) {
          const el = e.currentTarget;
          window.setTimeout(() => el.focus(), 0);
          return;
        }
        finish(true);
      }}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
          e.preventDefault();
          finish(true);
        } else if (e.key === 'Escape') {
          e.preventDefault();
          finish(false);
        }
      }}
      data-testid="track-inline-title-input"
    />
  );
}
