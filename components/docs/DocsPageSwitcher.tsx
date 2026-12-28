'use client';

import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { useRouter } from '@/i18n/navigation';
import type { DocsPageSummary } from '@/lib/docs-types';
import {
  DOCS_GOTO_BLOCK_EVENT,
  DOCS_SEARCH_DAYS,
  DOCS_SEARCH_SORTS,
  NO_SEARCH_FILTERS,
  hasSearchFilters,
  highlightParts,
  isPageSwitcherHotkey,
  searchFiltersQuery,
  searchTokens,
  type DocsSearchFilters,
  type DocsSearchPerson,
  type DocsSearchHit,
  type DocsSearchSort,
} from '@/lib/docs-search';
import DocsGlyph from './DocsGlyphs';
import DocsPageIcon from './DocsPageIcon';

/** Evento para abrirlo desde un botón (el del sidebar de Docs). */
export const DOCS_SWITCHER_EVENT = 'zs:docs-switcher';

interface SwitcherItem {
  id: string;
  title: string;
  icon: string | null;
  snippet: string | null;
  /** Fila de una base (se abre con ?row=). */
  row_id?: string | null;
  /** Bloque donde está lo buscado: el resultado se abre ahí. */
  block_id?: string | null;
}

function Highlighted({ text, tokens }: { text: string; tokens: string[] }) {
  return (
    <>
      {highlightParts(text, tokens).map((p, i) => (p.hit ? <mark key={i}>{p.text}</mark> : <span key={i}>{p.text}</span>))}
    </>
  );
}

/**
 * Switcher de páginas de Docs (Cmd+P / Ctrl+P), como el "Quick find" de
 * Notion: sin texto muestra las páginas editadas hace poco; con texto busca
 * en títulos y en el contenido de los bloques y muestra el fragmento. Vive
 * solo dentro de Docs; el Cmd+K global (CommandSearch) sigue igual.
 */
/** Las personas del workspace (id y nombre). Dura 5 minutos en memoria; un fallo no se guarda. */
let peopleCache: { at: number; rows: Promise<DocsSearchPerson[]> } | null = null;
function searchPeople(): Promise<DocsSearchPerson[]> {
  if (peopleCache && Date.now() - peopleCache.at < 300_000) return peopleCache.rows;
  const rows = fetch('/api/docs/members')
    .then((r) => (r.ok ? r.json() : Promise.reject(new Error('members'))))
    .then((d: { rows?: Array<{ id: string; name?: string | null }> }) =>
      (d.rows ?? []).filter((m) => m.id && m.name).map((m) => ({ id: m.id, name: String(m.name) })),
    )
    .catch(() => {
      peopleCache = null;
      return [];
    });
  peopleCache = { at: Date.now(), rows };
  return rows;
}

export default function DocsPageSwitcher({ pages, teamspaces = [] }: { pages: DocsPageSummary[]; teamspaces?: Array<{ id: string; name: string }> }) {
  const t = useTranslations('docs');
  const router = useRouter();
  const uid = useId();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const [hits, setHits] = useState<SwitcherItem[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [sel, setSel] = useState(0);
  // Filtros de la búsqueda: duran mientras el buscador está abierto.
  const [filters, setFilters] = useState<DocsSearchFilters>(NO_SEARCH_FILTERS);
  // Personas del workspace para el filtro "De": se piden al abrir el buscador (una vez cada 5 minutos).
  const [people, setPeople] = useState<DocsSearchPerson[]>([]);
  const inputRef = useRef<HTMLInputElement>(null);
  const prevFocusRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!isPageSwitcherHotkey(e)) return;
      // En Docs, Cmd+P abre el switcher en vez de imprimir (el PDF tiene su botón).
      e.preventDefault();
      setOpen((v) => !v);
    };
    const onOpen = () => setOpen(true);
    window.addEventListener('keydown', onKey);
    window.addEventListener(DOCS_SWITCHER_EVENT, onOpen);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener(DOCS_SWITCHER_EVENT, onOpen);
    };
  }, []);

  useEffect(() => {
    if (open) {
      prevFocusRef.current = document.activeElement as HTMLElement | null;
      setQ('');
      setHits(null);
      setFilters(NO_SEARCH_FILTERS);
      setSel(0);
      const id = window.setTimeout(() => inputRef.current?.focus(), 20);
      return () => window.clearTimeout(id);
    }
    prevFocusRef.current?.focus?.();
    prevFocusRef.current = null;
  }, [open]);

  useEffect(() => {
    if (!open) return;
    let alive = true;
    void searchPeople().then((rows) => {
      if (alive) setPeople(rows);
    });
    return () => {
      alive = false;
    };
  }, [open]);

  // Búsqueda con debounce; una respuesta vieja nunca pisa a la nueva.
  useEffect(() => {
    if (!open) return;
    const query = q.trim();
    if (!query) {
      setHits(null);
      setLoading(false);
      return;
    }
    const ctrl = new AbortController();
    setLoading(true);
    const id = window.setTimeout(() => {
      fetch(`/api/docs/search?content=1&q=${encodeURIComponent(query)}${searchFiltersQuery(filters)}`, { signal: ctrl.signal })
        .then((r) => (r.ok ? r.json() : { rows: [] }))
        .then((data: { rows?: DocsSearchHit[] }) => {
          setHits((data.rows ?? []).map((h) => ({ id: h.id, title: h.title, icon: h.icon, snippet: h.snippet, row_id: h.row_id, block_id: h.block_id })));
          setSel(0);
        })
        .catch(() => {})
        .finally(() => {
          if (!ctrl.signal.aborted) setLoading(false);
        });
    }, 150);
    return () => {
      ctrl.abort();
      window.clearTimeout(id);
    };
  }, [q, open, filters]);

  const recent = useMemo<SwitcherItem[]>(
    () =>
      [...pages]
        .sort((a, b) => b.updated_at.localeCompare(a.updated_at))
        .slice(0, 8)
        .map((p) => ({ id: p.id, title: p.title, icon: p.icon, snippet: null })),
    [pages],
  );

  const items = hits ?? (q.trim() ? [] : recent);
  const tokens = useMemo(() => searchTokens(q), [q]);

  const go = useCallback(
    (item: SwitcherItem) => {
      setOpen(false);
      prevFocusRef.current = null;
      if (item.row_id) {
        router.push(`/app/docs/${item.id}?row=${encodeURIComponent(item.row_id)}`);
        return;
      }
      // Resultado por contenido: se abre en el bloque donde está lo buscado.
      const hash = item.block_id ? `#${encodeURIComponent(item.block_id)}` : '';
      if (hash && window.location.pathname.endsWith(`/app/docs/${item.id}`)) {
        // Ya es la página abierta: no hay navegación, el editor baja hasta el bloque.
        window.history.replaceState(window.history.state, '', hash);
        window.dispatchEvent(new CustomEvent(DOCS_GOTO_BLOCK_EVENT, { detail: item.block_id }));
        return;
      }
      router.push(`/app/docs/${item.id}${hash}`);
    },
    [router],
  );

  if (!open) return null;

  const listId = `${uid}-list`;
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      setOpen(false);
    } else if (e.key === 'Tab') {
      // El foco no sale del buscador: Tab recorre el cuadro y los filtros, y vuelve a empezar.
      e.preventDefault();
      const stops = [inputRef.current, ...(e.currentTarget.querySelectorAll<HTMLElement>('.docs-switcher-filters select, .docs-switcher-filters input, .docs-switcher-filters button') ?? [])].filter(
        (el): el is HTMLElement => Boolean(el),
      );
      const at = stops.indexOf(document.activeElement as HTMLElement);
      stops[(at + (e.shiftKey ? -1 : 1) + stops.length) % stops.length]?.focus();
    } else if ((e.target as HTMLElement).closest('.docs-switcher-filters')) {
      // En los filtros las flechas y Enter son del control; Esc ya cerró arriba.
      return;
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      setSel((s) => Math.min(s + 1, items.length - 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setSel((s) => Math.max(s - 1, 0));
    } else if (e.key === 'Enter' && items[sel]) {
      e.preventDefault();
      go(items[sel]);
    }
  };

  return (
    <div className="cmdk-backdrop" onMouseDown={() => setOpen(false)}>
      <div
        className="cmdk docs-switcher"
        role="dialog"
        aria-modal="true"
        aria-label={t('switcher.title')}
        data-testid="docs-switcher"
        onMouseDown={(e) => e.stopPropagation()}
        onKeyDown={onKeyDown}
      >
        <input
          ref={inputRef}
          className="cmdk-input"
          role="combobox"
          aria-expanded="true"
          aria-controls={listId}
          aria-activedescendant={items[sel] ? `${listId}-${sel}` : undefined}
          aria-autocomplete="list"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder={t('switcher.placeholder')}
          aria-label={t('switcher.title')}
        />
        <div className="docs-switcher-filters" role="group" aria-label={t('switcher.filters.title')} data-testid="docs-switcher-filters">
          <div className="docs-switcher-filter">
            <span id={`${uid}-f-sort`}>{t('switcher.filters.sort')}</span>
            <select
              aria-labelledby={`${uid}-f-sort`}
              value={filters.sort}
              data-testid="docs-switcher-sort"
              onChange={(e) => setFilters((f) => ({ ...f, sort: e.target.value as DocsSearchSort }))}
            >
              {DOCS_SEARCH_SORTS.map((v) => (
                <option key={v} value={v}>
                  {t(`switcher.filters.sorts.${v}`)}
                </option>
              ))}
            </select>
          </div>
          <div className="docs-switcher-filter">
            <span id={`${uid}-f-edited`}>{t('switcher.filters.edited')}</span>
            <select
              aria-labelledby={`${uid}-f-edited`}
              value={String(filters.days)}
              data-testid="docs-switcher-days"
              onChange={(e) => setFilters((f) => ({ ...f, days: Number(e.target.value) }))}
            >
              {DOCS_SEARCH_DAYS.map((v) => (
                <option key={v} value={String(v)}>
                  {t(`switcher.filters.days.${v}`)}
                </option>
              ))}
            </select>
          </div>
          {teamspaces.length > 0 && (
            <div className="docs-switcher-filter">
              <span id={`${uid}-f-in`}>{t('switcher.filters.in')}</span>
              <select
                aria-labelledby={`${uid}-f-in`}
                value={filters.teamspace ?? ''}
                data-testid="docs-switcher-teamspace"
                onChange={(e) => setFilters((f) => ({ ...f, teamspace: e.target.value || null }))}
              >
                <option value="">{t('switcher.filters.anywhere')}</option>
                <option value="none">{t('switcher.filters.noTeamspace')}</option>
                {teamspaces.map((ts) => (
                  <option key={ts.id} value={ts.id}>
                    {ts.name}
                  </option>
                ))}
              </select>
            </div>
          )}
          {people.length > 1 && (
            <div className="docs-switcher-filter">
              <span id={`${uid}-f-by`}>{t('switcher.filters.by')}</span>
              <select
                aria-labelledby={`${uid}-f-by`}
                value={filters.person ?? ''}
                data-testid="docs-switcher-person"
                onChange={(e) => setFilters((f) => ({ ...f, person: e.target.value || null }))}
              >
                <option value="">{t('switcher.filters.anyone')}</option>
                {people.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
              </select>
            </div>
          )}
          <label className="docs-switcher-filter docs-switcher-check">
            <input
              type="checkbox"
              checked={filters.titleOnly}
              data-testid="docs-switcher-titles"
              onChange={(e) => setFilters((f) => ({ ...f, titleOnly: e.target.checked }))}
            />
            <span>{t('switcher.filters.titles')}</span>
          </label>
          {hasSearchFilters(filters) && (
            <button type="button" className="docs-switcher-clear" data-testid="docs-switcher-clear" onClick={() => setFilters(NO_SEARCH_FILTERS)}>
              {t('switcher.filters.clear')}
            </button>
          )}
        </div>
        <div className="cmdk-results" role="listbox" id={listId} aria-label={t('switcher.title')}>
          {!q.trim() && recent.length > 0 && (
            <p className="cmdk-group" role="presentation">
              {t('switcher.recent')}
            </p>
          )}
          {loading && hits === null && <p className="cmdk-state">{t('switcher.loading')}</p>}
          {!loading && q.trim() && items.length === 0 && (
            <p className="cmdk-state">{hasSearchFilters(filters) ? t('switcher.emptyFiltered') : t('switcher.empty')}</p>
          )}
          {!q.trim() && recent.length === 0 && <p className="cmdk-state">{t('switcher.noPages')}</p>}
          {items.map((item, i) => (
            <button
              key={`${item.id}:${item.row_id ?? ''}`}
              type="button"
              role="option"
              id={`${listId}-${i}`}
              aria-selected={i === sel}
              tabIndex={-1}
              className={`cmdk-item docs-switcher-item${i === sel ? ' sel' : ''}`}
              onMouseEnter={() => setSel(i)}
              onClick={() => go(item)}
            >
              <span className="docs-switcher-icon" aria-hidden="true">
                <DocsPageIcon icon={item.icon} pageId={item.id} size={16} fallback />
              </span>
              <span className="docs-switcher-text">
                <span className="docs-switcher-title">
                  <Highlighted text={item.title || t('untitled')} tokens={tokens} />
                </span>
                {item.snippet && (
                  <span className="docs-switcher-snippet">
                    <Highlighted text={item.snippet} tokens={tokens} />
                  </span>
                )}
              </span>
            </button>
          ))}
        </div>
        <p className="docs-switcher-foot" aria-hidden="true">
          {t('switcher.hint')}
        </p>
      </div>
    </div>
  );
}
