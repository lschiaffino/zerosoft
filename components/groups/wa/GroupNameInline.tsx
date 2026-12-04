'use client';

import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { GROUP_NAME_MAX } from '@/lib/wa-group-limits';
import { CheckIcon, Close, PencilIcon } from './icons';

/**
 * El nombre de un grupo de WhatsApp que se cambia ahí mismo (Lines e Inbox), como en la info del grupo de WhatsApp:
 * un clic en el nombre o en el lápiz abre el campo, Enter o el tilde guardan, Esc o la X lo dejan como estaba. El
 * nombre nuevo se ve enseguida (en el encabezado y la lista, con `onOptimistic`); si WhatsApp no lo acepta (la línea
 * no es admin, no está conectada, el proveedor no puede) vuelve el de antes y se dice por qué (`onError`).
 */
export type RenameResult = { ok: true; name: string } | { ok: false; code: string };

export interface GroupNameLabels {
  edit: string;
  field: string;
  save: string;
  cancel: string;
}

interface Props {
  value: string;
  canEdit: boolean;
  labels: GroupNameLabels;
  save: (name: string) => Promise<RenameResult>;
  onError: (code: string) => void;
  /** El nombre que se ve mientras tanto (y el de antes si no salió): el encabezado y la lista lo siguen. */
  onOptimistic?: (name: string) => void;
  onSaved?: (name: string) => void;
  className?: string;
  testid?: string;
}

/** Como lo guarda el servidor: espacios juntos y sin bordes. */
export const cleanGroupName = (text: string) => text.replace(/\s+/g, ' ').trim().slice(0, GROUP_NAME_MAX);

export default function GroupNameInline({ value, canEdit, labels, save, onError, onOptimistic, onSaved, className = '', testid = 'group-name' }: Props) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value);
  // Lo guardado mientras no llega el nombre del servidor (sin `onOptimistic`, el que se ve es este).
  const [pending, setPending] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const pencil = useRef<HTMLButtonElement>(null);
  // Al cerrar el campo (Esc o guardar), el foco vuelve al lápiz: un segundo Esc no cierra el panel sin querer.
  const refocus = useRef(false);
  useEffect(() => setPending(null), [value]);
  const shown = pending ?? value;
  // Lo último que se ve: si mientras se guardaba llegó otro nombre (lo cambiaron en el teléfono), no se pisa al volver atrás.
  const latest = useRef(shown);
  latest.current = shown;

  useEffect(() => {
    if (editing) input.current?.select();
    // Mientras se guarda el lápiz está apagado: el foco vuelve cuando termina.
    else if (refocus.current && !busy) {
      refocus.current = false;
      pencil.current?.focus();
    }
  }, [editing, busy]);

  const start = () => {
    if (busy) return;
    setDraft(shown);
    setEditing(true);
  };
  const cancel = () => {
    refocus.current = true;
    setEditing(false);
  };
  const commit = async () => {
    const text = cleanGroupName(draft);
    if (!text) {
      onError('invalid_name');
      input.current?.focus();
      return;
    }
    refocus.current = true;
    setEditing(false);
    if (text === shown) return;
    const before = shown;
    setPending(text);
    onOptimistic?.(text);
    setBusy(true);
    const r = await save(text).catch((): RenameResult => ({ ok: false, code: 'generic' }));
    setBusy(false);
    if (r.ok) {
      // El nombre como quedó en el servidor, también para la lista (un refresco a mitad de camino pudo traer el de antes).
      if (onOptimistic) {
        setPending(null);
        onOptimistic(r.name);
      } else setPending(r.name);
      onSaved?.(r.name);
      return;
    }
    setPending(null);
    // Vuelve el de antes solo si sigue a la vista el que se intentó guardar.
    if (latest.current === text) onOptimistic?.(before);
    onError(r.code);
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      // Esc cierra el campo, no el panel ni el chat.
      e.preventDefault();
      e.stopPropagation();
      cancel();
    } else if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
      e.preventDefault();
      void commit();
    }
  };

  if (!canEdit) {
    return (
      <span className={`wa-name-edit-static ${className}`} dir="auto" data-testid={testid}>
        {shown}
      </span>
    );
  }
  if (!editing) {
    return (
      <span className={`wa-name-edit ${className}`} data-testid={testid} aria-busy={busy || undefined}>
        <button type="button" className="wa-name-edit-text" onClick={start} title={labels.edit} dir="auto" disabled={busy} data-testid={`${testid}-text`}>
          {shown}
        </button>
        <button ref={pencil} type="button" className="wa-icon-btn wa-name-edit-pencil" onClick={start} aria-label={labels.edit} title={labels.edit} disabled={busy} data-testid={`${testid}-edit`}>
          <PencilIcon size={18} />
        </button>
      </span>
    );
  }
  return (
    // Sin el micrófono flotante de dictado (caía afuera del panel).
    <span className={`wa-name-edit is-editing ${className}`} data-testid={`${testid}-form`} data-voice-off>
      <input
        ref={input}
        className="input wa-name-edit-input"
        value={draft}
        maxLength={GROUP_NAME_MAX}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={onKey}
        aria-label={labels.field}
        dir="auto"
        autoFocus
      />
      <span className="wa-name-edit-count" aria-hidden="true">
        {GROUP_NAME_MAX - draft.length}
      </span>
      <button type="button" className="wa-icon-btn" onClick={cancel} aria-label={labels.cancel} title={labels.cancel} data-testid="group-edit-cancel">
        <Close size={18} />
      </button>
      <button type="button" className="wa-icon-btn is-primary" onClick={() => void commit()} aria-label={labels.save} title={labels.save} data-testid="group-edit-save">
        <CheckIcon size={18} />
      </button>
    </span>
  );
}
