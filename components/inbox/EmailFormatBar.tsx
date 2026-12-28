'use client';

import { useEffect, useRef, useState, type KeyboardEvent, type RefObject } from 'react';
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
/** Con `compact`, en el teléfono estos van al menú "Más formato" (la barra entra en un renglón). */
const EXTRA: EmailFormat[] = ['underline', 'strike', 'quote'];

/**
 * Los botones de formato (negrita, cursiva, subrayado, tachado, link, lista, cita), sin robarle el foco ni la selección
 * al campo. Con `compact` ("Mensaje nuevo", donde comparten renglón con la confirmación de lectura y "Ayudame a
 * escribir"), a 640 px o menos subrayado, tachado y cita pasan a un menú "Más formato" (styles/inbox.css).
 */
export function EmailFormatBar({ target, setText, disabled, compact = false }: { target: RefObject<HTMLTextAreaElement | null>; setText: (v: string) => void; disabled?: boolean; compact?: boolean }) {
  const t = useTranslations('inbox.composer');
  return (
    <span className={`ib-format${compact ? ' is-compact' : ''}`} role="group" aria-label={t('formatting')}>
      {BUTTONS.map((k) => (
        <button
          key={k}
          type="button"
          className={`btn btn-ghost btn-sm btn-icon ib-format-btn${compact && EXTRA.includes(k) ? ' ib-format-extra' : ''}`}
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
      {compact && <MoreFormats target={target} setText={setText} disabled={disabled} />}
    </span>
  );
}

/**
 * "Más formato" (solo en el teléfono, con `compact`): un menú chico adentro de la barra (no en un portal: dentro de un
 * <dialog> modal lo de afuera queda inerte). Flechas para moverse, Esc lo cierra sin cerrar el diálogo y devuelve el
 * foco al botón, un toque afuera lo cierra.
 */
function MoreFormats({ target, setText, disabled }: { target: RefObject<HTMLTextAreaElement | null>; setText: (v: string) => void; disabled?: boolean }) {
  const t = useTranslations('inbox.composer');
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLSpanElement>(null);
  const btn = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    menu.current?.querySelector<HTMLButtonElement>('[role="menuitem"]')?.focus({ preventScroll: true });
    const down = (e: PointerEvent) => {
      if (!(e.target instanceof Node) || !wrap.current?.contains(e.target)) setOpen(false);
    };
    window.addEventListener('pointerdown', down, true);
    return () => window.removeEventListener('pointerdown', down, true);
  }, [open]);
  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const items = [...(menu.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]') ?? [])];
    const i = items.indexOf(document.activeElement as HTMLButtonElement);
    if (e.key === 'Escape') {
      // Solo el menú: el diálogo de "Mensaje nuevo" sigue abierto.
      e.preventDefault();
      e.stopPropagation();
      setOpen(false);
      btn.current?.focus({ preventScroll: true });
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      items[(i + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length]?.focus({ preventScroll: true });
    } else if (e.key === 'Home' || e.key === 'End') {
      e.preventDefault();
      items[e.key === 'Home' ? 0 : items.length - 1]?.focus({ preventScroll: true });
    } else if (e.key === 'Tab') {
      setOpen(false);
    }
  };
  return (
    <span ref={wrap} className="ib-format-more">
      <button
        ref={btn}
        type="button"
        className="btn btn-ghost btn-sm btn-icon ib-format-btn"
        aria-label={t('format.more')}
        title={t('format.more')}
        aria-haspopup="menu"
        aria-expanded={open}
        data-testid="email-format-more"
        disabled={disabled}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => setOpen((o) => !o)}
      >
        <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
          <circle cx="5" cy="12" r="1.6" />
          <circle cx="12" cy="12" r="1.6" />
          <circle cx="19" cy="12" r="1.6" />
        </svg>
      </button>
      {open && (
        <div ref={menu} className="ib-format-menu" role="menu" aria-label={t('format.more')} data-testid="email-format-menu" onKeyDown={onKey}>
          {EXTRA.map((k) => (
            <button
              key={k}
              type="button"
              role="menuitem"
              tabIndex={-1}
              className="ib-format-menu-item"
              title={t(`format.${k}Hint`)}
              data-testid={`email-format-menu-${k}`}
              onClick={() => {
                setOpen(false);
                formatTextarea(target.current, k, setText);
              }}
            >
              <FormatIcon kind={k} />
              <span>{t(`format.${k}`)}</span>
            </button>
          ))}
        </div>
      )}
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
