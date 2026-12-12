'use client';

import type { KeyboardEvent, RefObject } from 'react';
import { useTranslations } from 'next-intl';
import { applyEmailFormat, type EmailFormat } from './email-format-ui';

/**
 * Formato del correo en un campo de texto (respuesta y "Mensaje nuevo"). El cambio entra como si se hubiera escrito
 * (execCommand insertText): ⌘Z lo deshace como cualquier otra cosa tipeada. Si el navegador no lo deja, se reemplaza
 * el valor (sin deshacer).
 */
export function formatTextarea(el: HTMLTextAreaElement | null, kind: EmailFormat, setText: (v: string) => void): void {
  if (!el) return;
  const old = el.value;
  const next = applyEmailFormat(old, el.selectionStart ?? old.length, el.selectionEnd ?? old.length, kind);
  // Nada cambia: no se toca el campo (un "delete" con el cursor quieto borraría la letra de atrás).
  if (next.text === old) return;
  // Solo el tramo que cambia (lo igual al principio y al final queda), así deshacer vuelve justo a lo de antes.
  let a = 0;
  while (a < old.length && a < next.text.length && old[a] === next.text[a]) a++;
  let b = 0;
  while (b < old.length - a && b < next.text.length - a && old[old.length - 1 - b] === next.text[next.text.length - 1 - b]) b++;
  el.focus();
  el.setSelectionRange(a, old.length - b);
  const inserted = next.text.slice(a, next.text.length - b);
  const ok = typeof document.execCommand === 'function' && (inserted ? document.execCommand('insertText', false, inserted) : document.execCommand('delete'));
  if (!ok || el.value !== next.text) setText(next.text);
  requestAnimationFrame(() => {
    el.focus();
    el.setSelectionRange(next.start, next.end);
  });
}

/** Teclas de formato, como en Gmail: ⌘B, ⌘I, ⌘U y ⌘⇧X (tachado). */
const SHORTCUTS: Record<string, EmailFormat> = { b: 'bold', i: 'italic', u: 'underline', 'shift+x': 'strike' };

/** ⌘B / ⌘I / ⌘U / ⌘⇧X en un campo de correo. Devuelve true si la tecla era de formato (y ya la usó). */
export function formatShortcut(e: KeyboardEvent<HTMLTextAreaElement>, setText: (v: string) => void): boolean {
  if (!(e.metaKey || e.ctrlKey) || e.altKey) return false;
  const kind = SHORTCUTS[`${e.shiftKey ? 'shift+' : ''}${e.key.toLowerCase()}`];
  if (!kind) return false;
  e.preventDefault();
  formatTextarea(e.currentTarget, kind, setText);
  return true;
}

const BUTTONS: EmailFormat[] = ['bold', 'italic', 'underline', 'strike', 'link', 'list', 'quote'];

/** Los botones de formato (negrita, cursiva, subrayado, tachado, link, lista, cita), sin robarle el foco ni la selección al campo. */
export function EmailFormatBar({ target, setText, disabled }: { target: RefObject<HTMLTextAreaElement | null>; setText: (v: string) => void; disabled?: boolean }) {
  const t = useTranslations('inbox.composer');
  return (
    <span className="ib-format" role="group" aria-label={t('formatting')}>
      {BUTTONS.map((k) => (
        <button
          key={k}
          type="button"
          className="btn btn-ghost btn-sm btn-icon ib-format-btn"
          aria-label={t(`format.${k}`)}
          data-testid={`email-format-${k}`}
          title={t(`format.${k}Hint`)}
          disabled={disabled}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => formatTextarea(target.current, k, setText)}
        >
          <FormatIcon kind={k} />
        </button>
      ))}
    </span>
  );
}

/** Íconos de formato del correo (trazos, como los demás del campo). */
function FormatIcon({ kind }: { kind: EmailFormat }) {
  const common = { width: 16, height: 16, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2, 'aria-hidden': true } as const;
  if (kind === 'bold') {
    return (
      <svg {...common}>
        <path d="M7 5h6a3.5 3.5 0 0 1 0 7H7zM7 12h7a3.5 3.5 0 0 1 0 7H7z" />
      </svg>
    );
  }
  if (kind === 'italic') {
    return (
      <svg {...common}>
        <path d="M11 5h6M7 19h6M14 5l-4 14" />
      </svg>
    );
  }
  if (kind === 'underline') {
    return (
      <svg {...common}>
        <path d="M7 4v7a5 5 0 0 0 10 0V4M5 20h14" />
      </svg>
    );
  }
  if (kind === 'strike') {
    return (
      <svg {...common}>
        <path d="M4 12h16M16.5 7.5C16 5.8 14.3 5 12 5c-2.8 0-4.5 1.3-4.5 3.2 0 1.3.8 2.2 2.3 2.8M8 16c.5 1.9 2.2 3 4.3 3 2.8 0 4.7-1.3 4.7-3.4 0-.6-.1-1.1-.4-1.6" />
      </svg>
    );
  }
  if (kind === 'quote') {
    return (
      <svg {...common}>
        <path d="M5 5v14M10 8h9M10 12h9M10 16h6" />
      </svg>
    );
  }
  if (kind === 'link') {
    return (
      <svg {...common}>
        <path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1" />
      </svg>
    );
  }
  return (
    <svg {...common}>
      <path d="M9 6h11M9 12h11M9 18h11M4.5 6h.01M4.5 12h.01M4.5 18h.01" />
    </svg>
  );
}
