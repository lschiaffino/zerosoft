'use client';

import { useCallback, useEffect, useMemo, useRef, useState, type FocusEvent, type KeyboardEvent } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { SEARCH_KINDS, type KindItem, type SearchKind } from '@/lib/wa-search-kinds';
import { parseDbUtc } from '@/lib/utils';
import { posterFrame } from './format';
import { ArrowLeft, DocIcon, LinkIcon, Mic, PhotoIcon, Play } from './icons';

/** Trae una página de resultados; null si falló. `before`: la fecha del último de la página anterior. */
export type KindLoader = (kind: SearchKind, q: string, before?: string) => Promise<{ items: KindItem[]; more: boolean } | null>;

type FocusBind = { onFocus: () => void; onBlur: (e: FocusEvent<HTMLElement>) => void; 'data-kinds-scope': '' };

/**
 * Si el buscador (o uno de los filtros) tiene el foco: la fila de filtros se ve mientras se busca, como en WhatsApp.
 * `bind` va en el campo y en la fila; pasar del campo a un filtro con Tab no la esconde.
 */
export function useSearchKindFocus(): { focused: boolean; bind: FocusBind } {
  const [focused, setFocused] = useState(false);
  // Un clic afuera saca el foco al apretar: si la fila se escondiera ahí, todo lo de abajo subiría antes de soltar y el
  // clic caería en otra cosa (otro chat, o ninguno). Con el botón apretado, se esconde recién después del clic.
  const pressed = useRef(false);
  const pendingHide = useRef(false);
  useEffect(() => {
    // Un foco que llegó antes de que la página hidratara no avisó con onFocus.
    if ((document.activeElement as HTMLElement | null)?.closest?.('[data-kinds-scope]')) setFocused(true);
    const down = () => {
      pressed.current = true;
    };
    const up = () => {
      pressed.current = false;
      if (!pendingHide.current) return;
      pendingHide.current = false;
      // Después del click que sigue a soltar el botón.
      window.setTimeout(() => setFocused(false), 0);
    };
    // Tab desde el buscador va al primer filtro: entre el campo y la fila hay otros botones (filtros, destacados) y,
    // pasando por ellos, la fila se escondería antes de llegar.
    const tab = (e: globalThis.KeyboardEvent) => {
      if (e.key !== 'Tab' || e.shiftKey || e.altKey || e.ctrlKey || e.metaKey) return;
      const from = document.activeElement as HTMLElement | null;
      if (!(from instanceof HTMLInputElement) || !from.closest('[data-kinds-scope]')) return;
      const first = document.querySelector<HTMLElement>('.wa-kind-chips button');
      if (!first) return;
      e.preventDefault();
      first.focus();
    };
    document.addEventListener('pointerdown', down, true);
    document.addEventListener('pointerup', up, true);
    document.addEventListener('pointercancel', up, true);
    document.addEventListener('keydown', tab);
    return () => {
      document.removeEventListener('keydown', tab);
      document.removeEventListener('pointerdown', down, true);
      document.removeEventListener('pointerup', up, true);
      document.removeEventListener('pointercancel', up, true);
    };
  }, []);
  const bind = useMemo<FocusBind>(
    () => ({
      onFocus: () => {
        pendingHide.current = false;
        setFocused(true);
      },
      onBlur: (e) => {
        const next = e.relatedTarget as HTMLElement | null;
        if (next?.closest?.('[data-kinds-scope]')) return;
        if (pressed.current) pendingHide.current = true;
        else setFocused(false);
      },
      'data-kinds-scope': '',
    }),
    [],
  );
  return { focused, bind };
}

/**
 * Los filtros del buscador de WhatsApp (Fotos, Videos, Links, Audio, Documentos): debajo del buscador de la lista,
 * mientras se busca. Elegir uno muestra eso de todos los chats (SearchKindResults); elegirlo otra vez lo saca.
 * Al tocarlos con el mouse el buscador no pierde el foco (así la fila no se esconde antes del clic).
 */
export function SearchKindChips({ value, onChange, bind }: { value: SearchKind | null; onChange: (kind: SearchKind | null) => void; bind?: FocusBind }) {
  const t = useTranslations('inboxWa.searchKinds');
  return (
    <div className="wa-kind-chips" role="group" aria-label={t('label')} data-testid="search-kinds" {...bind}>
      {SEARCH_KINDS.map((k) => (
        <button
          key={k}
          type="button"
          className={`wa-kind-chip${value === k ? ' is-on' : ''}`}
          aria-pressed={value === k}
          data-testid={`search-kind-${k}`}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => onChange(value === k ? null : k)}
        >
          {t(`kinds.${k}`)}
        </button>
      ))}
    </div>
  );
}

/**
 * Lo de un tipo en todos los chats, lo más nuevo primero, en lugar de la lista de chats: fotos y videos en cuadrícula;
 * links, audios y documentos en filas con el chat y la fecha. Elegir uno abre su chat en ese mensaje (`onOpen`).
 * Esc o la flecha vuelven a los chats (`onBack`).
 */
export function SearchKindResults({ kind, q, load, onOpen, onBack }: { kind: SearchKind; q: string; load: KindLoader; onOpen: (item: KindItem) => void; onBack: () => void }) {
  const t = useTranslations('inboxWa.searchKinds');
  const locale = useLocale();
  const [items, setItems] = useState<KindItem[] | null>(null);
  const [more, setMore] = useState(false);
  const [failed, setFailed] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const seq = useRef(0);

  const fetchPage = useCallback(
    async (append: KindItem[] | null) => {
      const n = ++seq.current;
      setFailed(false);
      if (!append) setItems(null);
      else setLoadingMore(true);
      const last = append?.[append.length - 1]?.sentAt;
      const res = await load(kind, q, last);
      if (n !== seq.current) return;
      setLoadingMore(false);
      if (!res) {
        if (!append) setFailed(true);
        else setMore(true);
        return;
      }
      const seen = new Set((append ?? []).map((i) => i.id));
      setItems([...(append ?? []), ...res.items.filter((i) => !seen.has(i.id))]);
      setMore(res.more);
    },
    [kind, q, load],
  );

  useEffect(() => {
    void fetchPage(null);
  }, [fetchPage]);

  const when = (iso: string) => {
    const d = parseDbUtc(iso);
    if (Number.isNaN(d.getTime())) return '';
    const now = new Date();
    if (d.toDateString() === now.toDateString()) return d.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' });
    return d.toLocaleDateString(locale, { day: 'numeric', month: 'short', year: d.getFullYear() === now.getFullYear() ? undefined : 'numeric' });
  };
  const who = (i: KindItem) => (i.fromMe ? t('you') : i.senderName);
  const meta = (i: KindItem) => [i.chatName, who(i), when(i.sentAt)].filter(Boolean).join(' · ');
  const title = (i: KindItem) => {
    if (kind === 'links') return (i.links?.[0] ?? i.body).replace(/^https?:\/\//, '');
    if (kind === 'docs' || kind === 'audio') return i.name || i.body.trim() || t(`one.${kind}`);
    return i.body.trim() || t(`one.${kind}`);
  };

  function onKeyDown(e: KeyboardEvent<HTMLElement>) {
    if (e.key !== 'Escape') return;
    e.preventDefault();
    e.stopPropagation();
    onBack();
  }

  const grid = kind === 'photos' || kind === 'videos';
  return (
    <section className="wa-kind-results" aria-label={t('results', { kind: t(`kinds.${kind}`) })} data-testid="search-kind-results" data-kind={kind} onKeyDown={onKeyDown}>
      <div className="wa-kind-head">
        <button type="button" className="wa-icon-btn" onClick={onBack} aria-label={t('back')} title={t('back')} data-testid="search-kind-back">
          <ArrowLeft size={20} />
        </button>
        <h3 className="wa-kind-title">{t(`kinds.${kind}`)}</h3>
      </div>
      {failed ? (
        <p className="ui-error wa-kind-note" role="alert">
          {t('loadError')}{' '}
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => void fetchPage(null)}>
            {t('retry')}
          </button>
        </p>
      ) : items === null ? (
        <div className={grid ? 'wa-kind-grid' : 'ui-loading-stack wa-kind-loading'} aria-busy="true" aria-label={t('loading')}>
          {[0, 1, 2, 3, 4, 5].map((i) => (
            <span key={i} className={grid ? 'ui-skeleton wa-kind-thumb' : 'ui-skeleton ui-skeleton-row'} />
          ))}
        </div>
      ) : items.length === 0 ? (
        <p className="wa-kind-note ui-help" data-testid="search-kind-empty">
          {q.trim() ? t('noMatch') : t(`empty.${kind}`)}
        </p>
      ) : grid ? (
        <ul className="wa-kind-grid" aria-label={t(`kinds.${kind}`)}>
          {items.map((i) => (
            <li key={i.id}>
              <button
                type="button"
                className="wa-kind-thumb"
                onClick={() => onOpen(i)}
                aria-label={`${title(i)} · ${meta(i)}`}
                title={meta(i)}
                data-testid="search-kind-item"
                data-id={i.id}
                data-chat={i.chatId}
              >
                {!i.url ? (
                  <span className="wa-kind-thumb-icon" aria-hidden="true">
                    {i.video ? <Play size={22} /> : <PhotoIcon size={22} />}
                  </span>
                ) : i.video ? (
                  <>
                    <video src={posterFrame(i.url)} muted preload="metadata" tabIndex={-1} aria-hidden="true" />
                    <span className="wa-kind-play" aria-hidden="true">
                      <Play size={16} />
                    </span>
                  </>
                ) : (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={i.url} alt="" loading="lazy" />
                )}
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <ul className="wa-kind-list" aria-label={t(`kinds.${kind}`)}>
          {items.map((i) => (
            <li key={i.id}>
              <button type="button" className="wa-kind-row" onClick={() => onOpen(i)} data-testid="search-kind-item" data-id={i.id} data-chat={i.chatId}>
                <span className="wa-kind-icon" aria-hidden="true">
                  {kind === 'links' ? <LinkIcon size={18} /> : kind === 'audio' ? <Mic size={18} /> : <DocIcon size={18} />}
                </span>
                <span className="wa-kind-main">
                  <span className={`wa-kind-name${kind === 'links' ? ' is-link' : ''}`} dir="auto">
                    {title(i)}
                  </span>
                  <span className="wa-kind-meta">{meta(i)}</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {items && items.length > 0 && more && (
        <div className="wa-kind-more">
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => void fetchPage(items)} disabled={loadingMore} data-testid="search-kind-more">
            {loadingMore ? t('loading') : t('more')}
          </button>
        </div>
      )}
    </section>
  );
}
