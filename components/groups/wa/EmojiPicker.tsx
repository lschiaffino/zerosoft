'use client';

import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent as ReactPointerEvent } from 'react';
import { useTranslations } from 'next-intl';
import SearchClear from '@/components/app/SearchClear';
import { emojiKeywordsMatch, loadAllEmoji, type EmojiGroup, type EmojiGroupKey } from '@/lib/emoji-all';
import { hasSkinTones, onSkinToneChange, readSkinTone, registerSkinTones, SKIN_TONE_SAMPLE, SKIN_TONES, withSkinTone, writeSkinTone, type SkinTone } from '@/lib/emoji-skin';
import type { EmojiCategory } from './emoji-data';
import StickerPanel, { type StickerTab } from './StickerPanel';
import GifPanel, { type GifTab } from './GifPanel';
import { ALIASES, readRecent, recentWithDefaults, saveRecent } from './emoji-recent';
import { useDismiss } from './useDismiss';

/** Íconos de las pestañas Emoji | GIF | Stickers (como las de WhatsApp: ícono arriba del nombre). */
const SmileyTab = () => (
  <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
    <circle cx="12" cy="12" r="9" />
    <path d="M8.5 14.5c.9 1.2 2.1 1.8 3.5 1.8s2.6-.6 3.5-1.8M9 9.5h.01M15 9.5h.01" />
  </svg>
);
const GifTabIcon = () => (
  <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
    <rect x="2.5" y="5" width="19" height="14" rx="3" />
    <path d="M10 10.2a2 2 0 0 0-1.6-.7c-1.3 0-2.1 1-2.1 2.5s.8 2.5 2.1 2.5c1 0 1.6-.6 1.6-1.6V12H8.6M12.6 9.6v4.8M15.4 14.4V9.6h2.6M15.4 12h2.1" />
  </svg>
);
const StickerTabIcon = () => (
  <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
    <path d="M15.5 21H7a4 4 0 0 1-4-4V7a4 4 0 0 1 4-4h10a4 4 0 0 1 4 4v8.5Z" />
    <path d="M21 15h-3a3 3 0 0 0-3 3v3" />
    <path d="M8.5 13.5c1 1.2 2.2 1.8 3.5 1.8M9 9h.01M15 9h.01" />
  </svg>
);

/** Última pestaña del panel (Emoji, GIFs o Stickers), como WhatsApp Web la recuerda. */
const PANEL_KEY = 'zs-wa-expression-tab';
const CATS: Array<{ key: 'recent' | EmojiCategory; icon: string }> = [
  { key: 'recent', icon: '🕘' },
  { key: 'smileys', icon: '😀' },
  { key: 'nature', icon: '🐻' },
  { key: 'food', icon: '🍔' },
  { key: 'activities', icon: '⚽' },
  { key: 'travel', icon: '🚗' },
  { key: 'objects', icon: '💡' },
  { key: 'symbols', icon: '❤️' },
  { key: 'flags', icon: '🏳️' },
];

// Recientes y alias de búsqueda viven en ./emoji-recent (los usa el composer sin cargar el panel).
export { ALIASES, RECENT_KEY, readRecent, saveRecent } from './emoji-recent';

/** [emoji base (sin tono), nombre en inglés para leer, palabras de búsqueda en inglés, español y portugués]. */
type Item = [emoji: string, label: string, keywords: string];
type Data = Record<EmojiCategory, Item[]>;

/** Los grupos de Unicode en las pestañas de WhatsApp: caras y personas van juntas, como "Smileys y personas". */
const GROUP_TAB: Record<EmojiGroupKey, EmojiCategory> = {
  smileys: 'smileys',
  people: 'smileys',
  nature: 'nature',
  food: 'food',
  activities: 'activities',
  travel: 'travel',
  objects: 'objects',
  symbols: 'symbols',
  flags: 'flags',
};

const bare = (e: string) => e.replace(/\uFE0F/g, '');

/** Lo que llega primero (chico, solo en inglés): sirve hasta que carga el conjunto completo. */
function fromBasic(basic: Record<EmojiCategory, Array<[string, string]>>): Data {
  const out = {} as Data;
  for (const [k, list] of Object.entries(basic) as Array<[EmojiCategory, Array<[string, string]>]>) out[k] = list.map(([e, name]) => [e, name, name]);
  return out;
}

/**
 * El conjunto completo de Unicode (lib/emoji-all: manos que señalan, personas, oficios, con sus tonos de piel),
 * como el selector de WhatsApp. El nombre que se lee es el de Unicode cuando lo tenemos; si no, el corto.
 */
function fromFull(basic: Record<EmojiCategory, Array<[string, string]>>, groups: readonly EmojiGroup[]): Data {
  const names = new Map<string, string>();
  for (const list of Object.values(basic)) for (const [e, name] of list) names.set(bare(e), name);
  const out: Data = { smileys: [], nature: [], food: [], activities: [], travel: [], objects: [], symbols: [], flags: [] };
  for (const g of groups) {
    const tab = GROUP_TAB[g.key] ?? 'symbols';
    for (const [e, short, words] of g.emojis) {
      const label = names.get(bare(e)) ?? short.replace(/_/g, ' ');
      out[tab].push([e, label, `${label.toLowerCase()} ${words}`]);
    }
  }
  return out;
}

/** Cuánto hay que dejar apretado un emoji con el dedo para que aparezcan sus tonos. */
const LONG_PRESS_MS = 450;

export type ExpressionPanel = 'emoji' | 'gifs' | 'stickers';
type Panel = ExpressionPanel;

function readPanel(has: { gifs: boolean; stickers: boolean }, asked?: Panel): Panel {
  // Un atajo (Ctrl+Alt+E, G o S, como WhatsApp Web) abre en su pestaña si este campo la tiene.
  if (asked && (asked === 'emoji' || has[asked])) {
    try {
      window.localStorage.setItem(PANEL_KEY, asked);
    } catch {
      // Sin storage: igual abre en esa pestaña.
    }
    return asked;
  }
  try {
    const v = window.localStorage.getItem(PANEL_KEY);
    return v === 'stickers' && has.stickers ? 'stickers' : v === 'gifs' && has.gifs ? 'gifs' : 'emoji';
  } catch {
    return 'emoji';
  }
}

/**
 * Panel de emojis del composer, como el de WhatsApp Web: búsqueda,
 * pestañas por categoría (con los recientes) y la grilla. Los datos se cargan
 * aparte la primera vez que se abre. Esc cierra; flechas recorren la grilla.
 * Con `gifs` o `stickers`, arriba van las pestañas Emoji | GIFs | Stickers
 * (GifPanel, StickerPanel).
 */
export default function EmojiPicker({
  onPick,
  onClose,
  stickers,
  gifs,
  initialPanel,
  onPanelChange,
}: {
  onPick: (emoji: string) => void;
  /** 'escape' (el foco vuelve al campo), 'outside' (un toque afuera: el foco queda ahí) o 'pick' (mandó un GIF). */
  onClose: (reason: 'escape' | 'outside' | 'pick') => void;
  stickers?: StickerTab;
  gifs?: GifTab;
  /** La pestaña con la que abre (un atajo de teclado); sin esto, la última que se usó. */
  initialPanel?: Panel;
  /** La pestaña que muestra, al abrir y cada vez que cambia. */
  onPanelChange?: (panel: Panel) => void;
}) {
  const t = useTranslations('groups.wa');
  const ref = useRef<HTMLDivElement>(null);
  const [panel, setPanel] = useState<Panel>(() => readPanel({ gifs: Boolean(gifs), stickers: Boolean(stickers) }, initialPanel));
  const choosePanel = (p: Panel) => {
    setPanel(p);
    try {
      window.localStorage.setItem(PANEL_KEY, p);
    } catch {
      // Sin storage: abre en Emoji.
    }
  };
  useEffect(() => onPanelChange?.(panel), [panel, onPanelChange]);
  const searchRef = useRef<HTMLInputElement>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  const [data, setData] = useState<Data | null>(null);
  // Con el conjunto completo llegan los tonos de piel: hasta entonces todo se ve amarillo y sin marca de tonos.
  const [full, setFull] = useState(false);
  const [q, setQ] = useState('');
  const [recent, setRecent] = useState<string[]>([]);
  const [active, setActive] = useState<'recent' | EmojiCategory>('smileys');
  // Tono de piel de manos y personas, como WhatsApp: se elige una vez (se guarda en este navegador, el mismo de Docs).
  const [tone, setTone] = useState<SkinTone>(0);
  const [toneRow, setToneRow] = useState(false);
  const toneBtnRef = useRef<HTMLButtonElement>(null);
  // Los tonos de un emoji (clic derecho o dejarlo apretado): arriba de ese emoji, dentro de la grilla.
  const [toneFor, setToneFor] = useState<{ base: string; left: number; top: number } | null>(null);
  const press = useRef<{ timer: number; fired: boolean } | null>(null);

  // Solo al abrir: un onClose nuevo en cada render del padre no vuelve a la pestaña de recientes ni roba el foco.
  useEffect(() => {
    let alive = true;
    const basic = import('./emoji-data').then((m) => m.EMOJI_DATA);
    void basic.then((d) => alive && setData((prev) => prev ?? fromBasic(d)));
    Promise.all([basic, loadAllEmoji()])
      .then(([d, groups]) => {
        registerSkinTones(groups);
        if (!alive) return;
        setData(fromFull(d, groups));
        setFull(true);
      })
      .catch(() => {
        // Sin el conjunto completo queda el básico, sin tonos.
      });
    setRecent(readRecent());
    setActive('recent');
    setTone(readSkinTone());
    const off = onSkinToneChange(setTone);
    searchRef.current?.focus();
    return () => {
      alive = false;
      off();
      if (press.current) window.clearTimeout(press.current.timer);
    };
  }, []);
  const toneOpen = toneRow || toneFor !== null;
  // Toque o clic afuera (el botón que lo abre no cuenta: lo alterna), Esc u otro overlay que se abre: se cierra.
  // Con los tonos abiertos, Esc cierra solo los tonos (abajo).
  useDismiss(true, (reason) => onClose(reason === 'escape' ? 'escape' : 'outside'), [ref, '[data-emoji-toggle]'], { escape: !toneOpen });
  useEffect(() => {
    if (!toneOpen) return;
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopPropagation();
      if (toneRow) toneBtnRef.current?.focus();
      setToneRow(false);
      setToneFor(null);
    };
    document.addEventListener('keydown', onKey, true);
    return () => document.removeEventListener('keydown', onKey, true);
  }, [toneOpen, toneRow]);

  const results = useMemo(() => {
    const needle = q.trim().toLowerCase();
    if (!data || !needle) return null;
    const alias = ALIASES[needle]?.split(/\s+/);
    const all = Object.values(data).flat();
    // Palabras en inglés, español y portugués (el conjunto completo); los alias de siempre para los más usados.
    return all
      .filter(([, label, words]) => emojiKeywordsMatch(words, needle) || (alias ? alias.some((w) => label.toLowerCase().includes(w)) : label.toLowerCase().includes(needle)))
      .slice(0, 120);
  }, [q, data]);

  function pick(e: string) {
    const next = [e, ...recent.filter((x) => x !== e)].slice(0, 32);
    setRecent(next);
    saveRecent(next);
    onPick(e);
  }

  function chooseTone(n: SkinTone) {
    writeSkinTone(n);
    setTone(n);
    setToneRow(false);
    toneBtnRef.current?.focus();
  }

  /** Abre los tonos del emoji arriba de su botón (abajo si está en la primera fila), sin salirse de la grilla. */
  function openTones(base: string, btn: HTMLElement) {
    const grid = gridRef.current;
    if (!grid || !hasSkinTones(base)) return;
    // Seis botones de 36px (40px con el dedo, styles/app-shared.css) con 2px entre sí y 4px de borde.
    const size = window.matchMedia?.('(pointer: coarse)').matches ? 40 : 36;
    const width = 6 * size + 5 * 2 + 8;
    const left = Math.max(0, Math.min(btn.offsetLeft + btn.offsetWidth / 2 - width / 2, grid.clientWidth - width));
    const above = btn.offsetTop - grid.scrollTop > size + 12;
    setToneRow(false);
    setToneFor({ base, left, top: above ? btn.offsetTop - size - 10 : btn.offsetTop + btn.offsetHeight + 4 });
  }

  function onPressStart(e: ReactPointerEvent<HTMLButtonElement>, base: string) {
    if (press.current) window.clearTimeout(press.current.timer);
    press.current = null;
    if (e.pointerType !== 'touch' || !hasSkinTones(base)) return;
    const btn = e.currentTarget;
    const timer = window.setTimeout(() => {
      if (press.current) press.current.fired = true;
      openTones(base, btn);
    }, LONG_PRESS_MS);
    press.current = { timer, fired: false };
  }
  function onPressEnd() {
    if (press.current) window.clearTimeout(press.current.timer);
  }

  function onKey(e: KeyboardEvent<HTMLDivElement>) {
    const all = [...(gridRef.current?.querySelectorAll<HTMLButtonElement>('button[data-emoji]') ?? [])];
    const i = all.indexOf(document.activeElement as HTMLButtonElement);
    const step = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: 9, ArrowUp: -9 }[e.key];
    if (step && (i >= 0 || e.key === 'ArrowDown')) {
      e.preventDefault();
      all[i < 0 ? 0 : Math.min(all.length - 1, Math.max(0, i + step))]?.focus();
    }
  }

  // Recientes quedan como se mandaron (con su tono); el resto se ve con el tono elegido.
  const list: Item[] = results ?? (active === 'recent' ? recentWithDefaults(recent).map((e) => [e, e, e] as Item) : (data?.[active] ?? []));
  const isRecent = !results && active === 'recent';

  const panels: Panel[] = ['emoji', ...(gifs ? (['gifs'] as const) : []), ...(stickers ? (['stickers'] as const) : [])];
  const panelTabs =
    panels.length > 1 ? (
      <div className="wa-xp-tabs" role="tablist" aria-label={t('stickers.panels')}>
        {panels.map((p) => (
          <button key={p} type="button" role="tab" aria-selected={panel === p} data-panel={p} onClick={() => choosePanel(p)}>
            <span className="wa-xp-ico" aria-hidden="true">
              {p === 'emoji' ? <SmileyTab /> : p === 'gifs' ? <GifTabIcon /> : <StickerTabIcon />}
            </span>
            <span>{p === 'emoji' ? t('emoji') : p === 'gifs' ? t('gifs.tab') : t('stickers.tab')}</span>
          </button>
        ))}
      </div>
    ) : null;

  if (gifs && panel === 'gifs') {
    return (
      <div className="wa-emoji is-gifs" data-testid="expression-panel" data-voice-off role="dialog" aria-label={t('gifs.tab')} ref={ref} onKeyDown={onKey}>
        {panelTabs}
        <GifPanel api={gifs.api} onSend={gifs.onSend} onSent={() => onClose('pick')} />
      </div>
    );
  }

  if (stickers && panel === 'stickers') {
    return (
      <div className="wa-emoji is-stickers" data-testid="expression-panel" data-voice-off role="dialog" aria-label={t('stickers.tab')} ref={ref} onKeyDown={onKey}>
        {panelTabs}
        {/* Una colección por línea: al cambiar de línea el panel arranca de nuevo con la de esa. */}
        <StickerPanel key={`${stickers.api}|${stickers.line}`} api={stickers.api} line={stickers.line} onSend={stickers.onSend} />
      </div>
    );
  }

  return (
    <div
      className="wa-emoji"
      data-testid="expression-panel"
      data-voice-off
      role="dialog"
      aria-label={t('emoji')}
      ref={ref}
      onKeyDown={onKey}
      onPointerDown={(e) => {
        // Un toque en el panel fuera de los tonos abiertos solo los cierra, como un menú: el emoji de abajo no se elige
        // (el clic que sigue se descarta; el próximo toque en un emoji lo vuelve a armar, en onPressStart).
        if (!toneFor || (e.target as Element).closest('.wa-emoji-skins')) return;
        setToneFor(null);
        press.current = { timer: 0, fired: true };
      }}
    >
      {panelTabs}
      <div className="wa-emoji-tabs" role="tablist" aria-label={t('emojiCategories')}>
        {CATS.map((c) => (
          <button
            key={c.key}
            type="button"
            role="tab"
            aria-selected={!results && active === c.key}
            aria-label={t(`emojiSets.${c.key}`)}
            title={t(`emojiSets.${c.key}`)}
            onClick={() => {
              setQ('');
              setActive(c.key);
              gridRef.current?.scrollTo({ top: 0 });
            }}
          >
            {c.icon}
          </button>
        ))}
      </div>
      <div className="wa-emoji-search-row">
        <div className="wa-emoji-search-box">
          <input
            ref={searchRef}
            className="wa-emoji-search"
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder={t('emojiSearch')}
            aria-label={t('emojiSearch')}
            data-clearable=""
          />
          <SearchClear shown={q !== ''} onClear={() => setQ('')} label={t('clearSearch')} />
        </div>
        {full && (
          <button
            type="button"
            ref={toneBtnRef}
            className="wa-emoji-tone-btn"
            aria-label={`${t('skinTone')}: ${t(`skinTones.${tone}`)}`}
            title={t('skinTone')}
            aria-expanded={toneRow}
            data-testid="wa-emoji-skin-tone"
            onClick={() => {
              setToneFor(null);
              setToneRow((v) => !v);
            }}
          >
            <span aria-hidden="true">{SKIN_TONE_SAMPLE[tone]}</span>
          </button>
        )}
      </div>
      {full && toneRow && (
        <div className="wa-emoji-tones" role="radiogroup" aria-label={t('skinTone')} data-testid="wa-emoji-tones">
          {SKIN_TONES.map((n) => (
            <button
              key={n}
              type="button"
              role="radio"
              aria-checked={n === tone}
              aria-label={t(`skinTones.${n}`)}
              title={t(`skinTones.${n}`)}
              data-tone={n}
              autoFocus={n === tone}
              onClick={() => chooseTone(n)}
            >
              <span aria-hidden="true">{SKIN_TONE_SAMPLE[n]}</span>
            </button>
          ))}
        </div>
      )}
      <p className="wa-emoji-title">{results ? t('emojiResults') : t(`emojiSets.${active}`)}</p>
      <div
        className="wa-emoji-grid"
        ref={gridRef}
        onScroll={() => setToneFor(null)}
      >
        {!data && <p className="wa-emoji-empty">…</p>}
        {data && list.length === 0 && <p className="wa-emoji-empty">{results ? t('emojiNone') : ''}</p>}
        {list.map(([base, name]) => {
          const e = isRecent ? base : withSkinTone(base, tone);
          const skins = full && !isRecent && hasSkinTones(base);
          return (
            <button
              key={base}
              type="button"
              data-emoji
              {...(skins ? { 'data-skins': '' } : {})}
              onClick={() => {
                // Si el dedo lo dejó apretado se abrieron los tonos: ese toque no lo manda.
                if (press.current?.fired) {
                  press.current = null;
                  return;
                }
                pick(e);
              }}
              onContextMenu={
                skins
                  ? (ev) => {
                      ev.preventDefault();
                      openTones(base, ev.currentTarget);
                    }
                  : undefined
              }
              onPointerDown={(ev) => onPressStart(ev, base)}
              onPointerUp={skins ? onPressEnd : undefined}
              onPointerLeave={skins ? onPressEnd : undefined}
              onPointerCancel={skins ? onPressEnd : undefined}
              aria-label={name}
              title={name}
            >
              {e}
            </button>
          );
        })}
        {toneFor && (
          <div className="wa-emoji-skins" role="group" aria-label={t('skinTone')} data-testid="wa-emoji-skins" style={{ left: toneFor.left, top: toneFor.top }}>
            {SKIN_TONES.map((n) => {
              const v = withSkinTone(toneFor.base, n);
              return (
                <button
                  key={n}
                  type="button"
                  data-tone={n}
                  aria-label={t(`skinTones.${n}`)}
                  title={t(`skinTones.${n}`)}
                  aria-pressed={n === tone}
                  autoFocus={n === tone}
                  onClick={() => {
                    // Como WhatsApp: el tono elegido queda para las demás manos y personas.
                    writeSkinTone(n);
                    setTone(n);
                    setToneFor(null);
                    pick(v);
                  }}
                >
                  {v}
                </button>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
