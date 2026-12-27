'use client';

import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { useTranslations } from 'next-intl';
import { emojiSuggestions } from '@/lib/docs-shortcuts';
import { loadDocsEmoji } from '@/lib/docs-emoji';
import { onSkinToneChange, readSkinTone, withSkinTone, type SkinTone } from '@/lib/emoji-skin';

interface EmojiShortcodePopoverProps {
  /** Lo tipeado después de `:`. */
  query: string;
  /** Posición fija (viewport) calculada por el editor a partir del cursor. */
  style?: CSSProperties;
  onSelect: (emoji: string) => void;
  onClose: () => void;
  /** ¿El cursor sigue justo después de lo tipeado? Si se movió, el menú se cierra sin tocar nada. */
  stillThere: () => boolean;
}

/**
 * Emojis por nombre al escribir `:nombre` (como en Notion y Slack): flechas para elegir, Enter o Tab
 * para insertar, Esc para cerrar y dejar el texto como está.
 */
export default function EmojiShortcodePopover({ query, style, onSelect, onClose, stillThere }: EmojiShortcodePopoverProps) {
  const t = useTranslations('docs');
  // El conjunto completo se suma cuando termina de cargar: la lista se vuelve a armar.
  const [loaded, setLoaded] = useState(0);
  useEffect(() => {
    let alive = true;
    loadDocsEmoji()
      .then(() => alive && setLoaded(1))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);
  // Las manos y personas salen con el tono de piel elegido en el selector de íconos.
  const [tone, setTone] = useState<SkinTone>(0);
  useEffect(() => {
    setTone(readSkinTone());
    return onSkinToneChange(setTone);
  }, []);
  const items = useMemo(
    () => emojiSuggestions(query, 8).map((item) => ({ ...item, emoji: withSkinTone(item.emoji, tone) })),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `loaded` avisa que el índice creció (y que hay tonos).
    [query, loaded, tone],
  );
  const [active, setActive] = useState(0);
  const rootRef = useRef<HTMLDivElement | null>(null);

  // Nueva consulta: la selección vuelve al primero.
  useEffect(() => {
    setActive(0);
  }, [query]);

  // Teclado en fase de captura (gana al keydown del editor), igual que el menú de `[[`.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!items.length) return;
      if (!stillThere()) {
        onClose();
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        e.stopPropagation();
        setActive((a) => (e.key === 'ArrowDown' ? (a + 1) % items.length : (a - 1 + items.length) % items.length));
      } else if ((e.key === 'Enter' || e.key === 'Tab') && !e.shiftKey && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault();
        e.stopPropagation();
        onSelect(items[Math.min(active, items.length - 1)].emoji);
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  });

  // Un clic afuera lo cierra (el texto queda como se escribió).
  useEffect(() => {
    const onDown = (e: PointerEvent) => {
      if (!rootRef.current?.contains(e.target as Node | null)) onClose();
    };
    document.addEventListener('pointerdown', onDown, true);
    return () => document.removeEventListener('pointerdown', onDown, true);
  }, [onClose]);

  useEffect(() => {
    rootRef.current?.querySelector('.docs-mention-item.sel')?.scrollIntoView({ block: 'nearest' });
  }, [active]);

  if (!items.length) return null;
  const sel = Math.min(active, items.length - 1);

  return (
    <div
      ref={rootRef}
      className="docs-mention-popover docs-emoji-popover"
      style={style}
      role="listbox"
      aria-label={t('editor.emojiPick.title')}
      data-testid="docs-emoji-popover"
      // El clic no le saca el foco al texto.
      onMouseDown={(e) => e.preventDefault()}
    >
      {items.map((item, i) => (
        <button
          key={item.emoji}
          type="button"
          role="option"
          aria-selected={i === sel}
          className={`docs-mention-item${i === sel ? ' sel' : ''}`}
          onMouseEnter={() => setActive(i)}
          onClick={() => onSelect(item.emoji)}
        >
          <span className="docs-emoji-popover-glyph" aria-hidden="true">
            {item.emoji}
          </span>
          <span className="docs-mention-title">:{item.name}:</span>
        </button>
      ))}
    </div>
  );
}
