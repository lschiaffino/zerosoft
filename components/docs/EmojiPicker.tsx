'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { emojiMatches } from '@/lib/emoji-names';
import { emojiKeywordsMatch, type EmojiGroup, type EmojiGroupKey } from '@/lib/emoji-all';
import { loadDocsEmoji } from '@/lib/docs-emoji';

interface EmojiPickerProps {
  value: string;
  onChange: (emoji: string) => void;
  /** Si está, el popover ofrece "Quitar ícono". */
  onRemove?: () => void;
  /** Clase del botón que abre el picker (por defecto, el ícono suelto). */
  triggerClassName?: string;
  /** Nombre accesible del botón (por defecto "Elegir ícono"). */
  triggerLabel?: string;
  /** Si está, el popover ofrece subir una imagen como ícono (ícono de página). */
  onUpload?: (file: File) => void;
  children: React.ReactNode;
}

const EMOJI_CATEGORIES: { key: string; emojis: string[] }[] = [
  {
    key: 'recent',
    emojis: ['📄', '✅', '📌', '💡', '🔥', '🚀', '📊', '📁', '📝', '⚙️'],
  },
  {
    key: 'smileys',
    emojis: ['😀', '😃', '😄', '😁', '😅', '😂', '🤣', '😊', '😇', '🙂', '😉', '😌', '😍', '🥰', '😘', '😗', '😙', '😚', '😋', '😛', '😝', '😜', '🤪', '🤨', '🧐', '🤓', '😎', '🥸', '🤩', '🥳'],
  },
  {
    key: 'objects',
    emojis: ['💼', '📁', '📂', '🗂️', '📅', '📆', '🗒️', '📋', '📌', '📍', '✂️', '🖊️', '🖋️', '✒️', '📝', '✏️', '🔍', '🔎', '🔐', '🔒', '🔓', '🔑', '🗝️', '💡', '🔦', '🔋', '🔌', '💻', '🖥️', '🖨️'],
  },
  {
    key: 'symbols',
    emojis: ['✅', '❌', '⭕', '❗', '❓', '‼️', '⁉️', '➡️', '⬅️', '⬆️', '⬇️', '↗️', '↘️', '↙️', '↖️', '🔴', '🟠', '🟡', '🟢', '🔵', '🟣', '⚫', '⚪', '🟤', '⭐', '🌟', '💫', '✨', '⚡', '🔥'],
  },
  {
    key: 'nature',
    emojis: ['🌱', '🌿', '☘️', '🍀', '🍁', '🍂', '🍃', '🌵', '🌴', '🌲', '🌳', '🌷', '🌹', '🌺', '🌸', '🌼', '🌻', '🌞', '🌝', '🌛', '🌜', '⭐', '🌟', '☁️', '⛅', '🌧️', '⛈️', '❄️', '🔥', '💧'],
  },
  {
    key: 'food',
    emojis: ['☕', '🍵', '🥤', '🍺', '🍷', '🍕', '🍔', '🍟', '🌭', '🍿', '🥐', '🥯', '🍞', '🥖', '🥨', '🧀', '🥚', '🍳', '🥞', '🧇', '🥓', '🥩', '🍗', '🍖', '🌮', '🌯', '🥗', '🥙', '🥪', '🍣'],
  },
];

/** El emoji que representa a cada grupo en la fila de atajos. */
const GROUP_ICON: Record<EmojiGroupKey, string> = {
  smileys: '😀',
  people: '👋',
  nature: '🌿',
  food: '🍔',
  travel: '🚗',
  activities: '⚽',
  objects: '💡',
  symbols: '❤️',
  flags: '🏁',
};

export default function EmojiPicker({ value, onChange, onRemove, triggerClassName, triggerLabel, onUpload, children }: EmojiPickerProps) {
  const t = useTranslations('docs');
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const wrapRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  // Todos los emojis: se piden al abrir por primera vez. Mientras llegan se ven los de siempre.
  const [all, setAll] = useState<EmojiGroup[] | null>(null);
  useEffect(() => {
    if (!open || all) return;
    let alive = true;
    loadDocsEmoji()
      .then((groups) => alive && setAll(groups))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [open, all]);
  const categories = useMemo(
    () => (all ? [EMOJI_CATEGORIES[0], ...all.map((g) => ({ key: g.key as string, emojis: g.emojis.map((e) => e[0]) }))] : EMOJI_CATEGORIES),
    [all],
  );
  /** Palabras de búsqueda de cada emoji: las del conjunto completo más los sinónimos de siempre. */
  const keywords = useMemo(() => {
    const map = new Map<string, string>();
    for (const g of all ?? []) for (const [emoji, , words] of g.emojis) map.set(emoji, words);
    return map;
  }, [all]);

  useEffect(() => {
    if (!open) return;
    const onClick = (e: MouseEvent) => {
      if (!wrapRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setOpen(false);
        // Focus was auto-moved into the popover search; give it back to the trigger.
        triggerRef.current?.focus();
      }
    };
    document.addEventListener('click', onClick);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('click', onClick);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const filtered = useMemo(() => {
    if (!query.trim()) return categories;
    // Búsqueda por nombre ("rocket", "cohete", "foguete"): una sola lista sin duplicados.
    const seen = new Set<string>();
    const emojis = categories.flatMap((cat) => cat.emojis).filter((emoji) => {
      if (seen.has(emoji)) return false;
      // Por los sinónimos de siempre (o el emoji mismo) o por las palabras del conjunto completo.
      const words = keywords.get(emoji);
      if (!emojiMatches(emoji, query) && !(words !== undefined && emojiKeywordsMatch(words, query))) return false;
      seen.add(emoji);
      return true;
    });
    return emojis.length ? [{ key: 'results', emojis }] : [];
  }, [query, categories, keywords]);
  /** Lleva la lista al grupo elegido en la fila de atajos. */
  const jumpTo = (key: string) => {
    const body = bodyRef.current;
    const target = body?.querySelector<HTMLElement>(`[data-emoji-group="${key}"]`);
    // La lista es el offsetParent de cada grupo (position: relative).
    if (body && target) body.scrollTop = target.offsetTop;
  };

  return (
    <div ref={wrapRef} className="emoji-picker-wrap">
      <button
        type="button"
        ref={triggerRef}
        className={triggerClassName ?? 'emoji-picker-trigger'}
        onClick={() => setOpen((v) => !v)}
        aria-label={triggerLabel ?? t('emoji.pick')}
        aria-expanded={open}
        aria-haspopup="dialog"
      >
        {children}
      </button>
      {open && (
        <div className="docs-menu emoji-picker-popover" role="dialog" aria-label={t('emoji.pick')}>
          <div className="emoji-picker-top">
            <input
              className="input emoji-picker-search"
              type="search"
              placeholder={t('emoji.search')}
              aria-label={t('emoji.search')}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                // Enter elige el primer resultado (como en Notion).
                if (e.key !== 'Enter' || e.nativeEvent.isComposing) return;
                e.preventDefault();
                const first = query.trim() ? filtered[0]?.emojis[0] : undefined;
                if (!first) return;
                onChange(first);
                setOpen(false);
                setQuery('');
                triggerRef.current?.focus();
              }}
              autoFocus
            />
            {onUpload && (
              <>
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => fileRef.current?.click()}>
                  {t('emoji.upload')}
                </button>
                <input
                  ref={fileRef}
                  type="file"
                  accept="image/png,image/jpeg,image/gif,image/webp"
                  hidden
                  data-testid="docs-icon-file"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    e.target.value = '';
                    if (f) {
                      onUpload(f);
                      setOpen(false);
                    }
                  }}
                />
              </>
            )}
            {onRemove && value && (
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => {
                  onRemove();
                  setOpen(false);
                  setQuery('');
                }}
              >
                {t('editor.removeIcon')}
              </button>
            )}
          </div>
          {all && !query.trim() && (
            <div className="emoji-picker-groups" role="toolbar" aria-label={t('emoji.groups')}>
              {all.map((g) => (
                <button
                  key={g.key}
                  type="button"
                  className="emoji-picker-group"
                  aria-label={t(`emoji.categories.${g.key}`)}
                  title={t(`emoji.categories.${g.key}`)}
                  data-testid={`emoji-group-${g.key}`}
                  onClick={() => jumpTo(g.key)}
                >
                  <span aria-hidden="true">{GROUP_ICON[g.key]}</span>
                </button>
              ))}
            </div>
          )}
          <div className="emoji-picker-body" ref={bodyRef}>
            {filtered.map((cat) => (
              <div key={cat.key} className="emoji-picker-category" data-emoji-group={cat.key}>
                <span className="emoji-picker-cat-name">{t(`emoji.categories.${cat.key}`)}</span>
                <div className="emoji-picker-grid">
                  {cat.emojis.map((emoji) => (
                    <button
                      key={emoji}
                      type="button"
                      className={`emoji-picker-item${emoji === value ? ' sel' : ''}`}
                      aria-pressed={emoji === value}
                      onClick={() => {
                        onChange(emoji);
                        setOpen(false);
                        setQuery('');
                      }}
                    >
                      {emoji}
                    </button>
                  ))}
                </div>
              </div>
            ))}
            {filtered.length === 0 && (
              <div className="emoji-picker-empty">{t('emoji.empty')}</div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
