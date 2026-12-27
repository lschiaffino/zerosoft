'use client';

import { useEffect, useRef, useState, useTransition } from 'react';
import { useTranslations } from 'next-intl';
import { useRouter } from '@/i18n/navigation';
import TrackIcon from './TrackIcon';
import { isTypingTarget } from './trackCommands';
import { normalizeSearchQuery, SEARCH_MAX_LENGTH } from '@/lib/track-search-text';

/**
 * Caja de Track › Search: Enter busca (la página se vuelve a pedir con ?q=, una búsqueda por vez), / vuelve al
 * campo, y con resultados J/K (o las flechas desde el campo) los recorren y Enter abre el que tiene el foco.
 */
export default function TrackSearchBox({ initial }: { initial: string }) {
  const t = useTranslations('trackList');
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [value, setValue] = useState(initial);
  const [pending, startTransition] = useTransition();

  // Volver atrás o adelante cambia ?q=: el campo lo sigue.
  useEffect(() => setValue(initial), [initial]);
  // Sin búsqueda hecha, el foco arranca en el campo.
  useEffect(() => {
    if (!initial) input.current?.focus();
  }, [initial]);

  const submit = () => {
    const q = normalizeSearchQuery(value);
    startTransition(() => router.push(q ? `/app/track/search?q=${encodeURIComponent(q)}` : '/app/track/search'));
  };

  useEffect(() => {
    const hits = () => Array.from(document.querySelectorAll<HTMLAnchorElement>('[data-testid="track-search-hit"]'));
    const move = (delta: number) => {
      const list = hits();
      if (!list.length) return false;
      const cur = list.indexOf(document.activeElement as HTMLAnchorElement);
      const next = cur < 0 ? (delta > 0 ? 0 : list.length - 1) : cur + delta;
      if (next < 0) input.current?.focus();
      else list[Math.min(next, list.length - 1)].focus();
      return true;
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (document.querySelector('.cmdk, [role="menu"], [role="dialog"], dialog[open]')) return;
      const inField = e.target === input.current;
      if (inField) {
        // Desde el campo, la flecha abajo entra a los resultados.
        if (e.key === 'ArrowDown' && move(1)) e.preventDefault();
        return;
      }
      if (isTypingTarget(e.target)) return;
      if (e.key === '/') {
        e.preventDefault();
        input.current?.focus();
        input.current?.select();
      } else if (e.key === 'j' || e.key === 'ArrowDown') {
        if (move(1)) e.preventDefault();
      } else if (e.key === 'k' || e.key === 'ArrowUp') {
        if (move(-1)) e.preventDefault();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  return (
    <form
      className="track-find-form"
      role="search"
      aria-busy={pending}
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <label className="track-find-field">
        <TrackIcon name="search" size={16} />
        <span className="sr-only">{t('search.label')}</span>
        <input
          ref={input}
          type="search"
          name="q"
          value={value}
          maxLength={SEARCH_MAX_LENGTH}
          onChange={(e) => setValue(e.target.value)}
          placeholder={t('search.placeholder')}
          className="input"
          autoComplete="off"
          enterKeyHint="search"
          data-testid="track-search-input"
        />
      </label>
      <button type="submit" className="btn btn-primary" disabled={pending} data-testid="track-search-submit">
        {pending ? t('search.searching') : t('search.submit')}
      </button>
    </form>
  );
}
