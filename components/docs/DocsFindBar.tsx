'use client';

/**
 * Buscar en la página (Cmd+F), como Notion: sin mayúsculas ni tildes (o con mayúsculas, con "Aa"), también dentro de toggles
 * cerrados (se abren al llegar). Resalta con la CSS Custom Highlight API, sin tocar el DOM de los
 * bloques editables.
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { useTranslations } from 'next-intl';
import { findInText, foldQuery, type FindOptions } from '@/lib/docs-find';
import { findFields, isDatabaseField, isHiddenText } from '@/lib/docs-find-fields';
import type { DocsReplaceField } from '@/lib/docs-replace';

const ALL = 'docs-find';
const CURRENT = 'docs-find-current';
/** Tope de coincidencias que se marcan (una página enorme con una letra no traba el editor). */
const MAX = 1000;

type Reg = Map<string, unknown>;
type HighlightCtor = new (...r: Range[]) => unknown;
function registry(): { reg: Reg; Ctor: HighlightCtor } | null {
  const reg = (globalThis as { CSS?: { highlights?: Reg } }).CSS?.highlights;
  const Ctor = (globalThis as { Highlight?: HighlightCtor }).Highlight;
  return reg && Ctor ? { reg, Ctor } : null;
}
function clearHighlights() {
  const r = registry();
  r?.reg.delete(ALL);
  r?.reg.delete(CURRENT);
}

interface Match {
  range: Range;
  /** Bloque que la contiene (null: el título). */
  blockId: string | null;
  /** Campo del modelo (título, texto, leyenda o celda), para reemplazar. */
  field: DocsReplaceField | null;
  /** Número de esta coincidencia dentro de su campo y cuántas tiene el campo. */
  nth: number;
  ofField: number;
}

function fieldOf(el: HTMLElement, blockId: string | null): DocsReplaceField | null {
  if (el.classList.contains('docs-title')) return { kind: 'title' };
  if (!blockId || isDatabaseField(el)) return null;
  if (el.classList.contains('docs-table-cell')) {
    const [row, col] = (el.dataset.cell ?? '').split(':').map(Number);
    return Number.isInteger(row) && Number.isInteger(col) ? { kind: 'cell', blockId, row, col } : null;
  }
  if (el.classList.contains('docs-media-caption')) return { kind: 'caption', blockId };
  return { kind: 'content', blockId };
}

/** Coincidencias en el título, el texto de cada bloque, las celdas de las tablas y las filas de las bases, en orden de la página. */
function collect(root: HTMLElement, query: string, opts: FindOptions): Match[] {
  const out: Match[] = [];
  for (const field of findFields(root)) {
    if (out.length >= MAX) break;
    const nodes: Text[] = [];
    const starts: number[] = [];
    let text = '';
    const walker = document.createTreeWalker(field, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      if (isHiddenText(n)) continue;
      nodes.push(n as Text);
      starts.push(text.length);
      text += n.nodeValue ?? '';
    }
    if (!text) continue;
    const at = (pos: number, end: boolean): [Text, number] => {
      // El fin de un rango va en el nodo del último carácter, no al principio del siguiente.
      let k = nodes.length - 1;
      while (k > 0 && (end ? starts[k] >= pos : starts[k] > pos)) k--;
      return [nodes[k], pos - starts[k]];
    };
    const blockId = field.closest<HTMLElement>('[data-block-anchor]')?.dataset.blockAnchor ?? null;
    const where = fieldOf(field, blockId);
    const first = out.length;
    for (const [s, e] of findInText(text, query, opts)) {
      if (out.length >= MAX) break;
      const range = document.createRange();
      const [sn, so] = at(s, false);
      const [en, eo] = at(e, true);
      range.setStart(sn, so);
      range.setEnd(en, eo);
      out.push({ range, blockId, field: where, nth: out.length - first, ofField: 0 });
    }
    for (let k = first; k < out.length; k++) out[k].ofField = out.length - first;
  }
  return out;
}

export interface DocsFindBarProps {
  rootRef: RefObject<HTMLElement | null>;
  /** Cambia cuando cambian los bloques: se vuelve a buscar. */
  version: unknown;
  initialQuery: string;
  /** Pedido de foco (Cmd+F otra vez con la barra abierta): cambia el número. */
  focusSignal: number;
  /** Paso pedido desde afuera (Cmd+G): +1 o -1, con un contador para repetir. */
  step: { dir: 1 | -1; n: number } | null;
  /** Abre los toggles que esconden el bloque; true si hubo que abrir alguno. */
  reveal: (blockId: string) => boolean;
  onClose: () => void;
  /**
   * Reemplazar (solo con permiso de edición; sin esto la barra solo busca). `one` cambia una
   * coincidencia y dice si pudo; `all` cambia todas y dice cuántas.
   */
  replace?: {
    one: (field: DocsReplaceField, nth: number, ofField: number, query: string, text: string, opts?: FindOptions) => boolean;
    all: (query: string, text: string, opts?: FindOptions) => number;
  };
}

export default function DocsFindBar({ rootRef, version, initialQuery, focusSignal, step, reveal, onClose, replace }: DocsFindBarProps) {
  const t = useTranslations('docs.editor.find');
  const [query, setQuery] = useState(initialQuery);
  const [replaceOpen, setReplaceOpen] = useState(false);
  /** Coincidir mayúsculas ("Aa"): busca y reemplaza solo lo escrito igual. Las tildes se siguen ignorando. */
  const [matchCase, setMatchCase] = useState(false);
  const [replacement, setReplacement] = useState('');
  /** Cuántas cambió el último "Reemplazar todo" (se muestra hasta tocar algo más). */
  const [replaced, setReplaced] = useState<number | null>(null);
  const replaceRef = useRef<HTMLInputElement | null>(null);
  /**
   * Después de reemplazar se vuelve a buscar un cuadro más tarde: el texto nuevo llega al DOM en
   * efectos del editor (el título, los bloques) que corren después de los de esta barra.
   */
  const [recount, setRecount] = useState(0);
  /** Tras reemplazar la última, la actual vuelve a la primera (no a la anterior). */
  const wrapNext = useRef(false);
  const [matches, setMatches] = useState<Match[]>([]);
  const [current, setCurrent] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);
  /** Hay que llevar la vista a la coincidencia actual en cuanto se pinte (al moverse, no al tipear en la página). */
  const scrollPending = useRef(true);

  useEffect(() => {
    inputRef.current?.focus();
    inputRef.current?.select();
  }, [focusSignal]);

  // Se busca después de pintar: los bloques ya están en el DOM con su texto.
  useLayoutEffect(() => {
    const root = rootRef.current;
    const found = root && query ? collect(root, query, { matchCase }) : [];
    setMatches(found);
    const wrap = wrapNext.current;
    setCurrent((c) => (!found.length ? 0 : c < found.length ? c : wrap ? 0 : found.length - 1));
  }, [query, matchCase, version, rootRef, recount]);

  useEffect(() => clearHighlights, []);

  // Las bases cambian lo que muestran sin que cambien los bloques (otra vista, "Mostrar más", una
  // base enlazada que termina de cargar): se vuelve a buscar en el cuadro siguiente.
  useEffect(() => {
    const root = rootRef.current;
    if (!root || !query || typeof MutationObserver === 'undefined') return;
    let frame = 0;
    const obs = new MutationObserver((records) => {
      if (frame) return;
      const inDb = records.some((r) => {
        const el = r.target instanceof Element ? r.target : r.target.parentElement;
        return !!el?.closest('.docs-db-wrap');
      });
      if (!inDb) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        setRecount((n) => n + 1);
      });
    });
    obs.observe(root, { childList: true, subtree: true, characterData: true });
    return () => {
      obs.disconnect();
      if (frame) cancelAnimationFrame(frame);
    };
  }, [rootRef, query]);

  useEffect(() => {
    const r = registry();
    if (!r) return;
    r.reg.delete(ALL);
    r.reg.delete(CURRENT);
    if (!matches.length) return;
    const cur = matches[current];
    r.reg.set(ALL, new r.Ctor(...matches.filter((m) => m !== cur).map((m) => m.range)));
    if (cur) r.reg.set(CURRENT, new r.Ctor(cur.range));
  }, [matches, current]);

  // Llevar la vista a la actual; si está en un toggle cerrado, primero se abre (y se vuelve a buscar).
  useEffect(() => {
    if (!scrollPending.current) return;
    const cur = matches[current];
    if (!cur) return;
    if (cur.blockId && reveal(cur.blockId)) return;
    scrollPending.current = false;
    const el = cur.range.startContainer.parentElement;
    el?.scrollIntoView({ block: 'center', inline: 'nearest' });
  }, [matches, current, reveal]);

  const go = useCallback(
    (dir: 1 | -1) => {
      if (!matches.length) return;
      scrollPending.current = true;
      setCurrent((c) => (c + dir + matches.length) % matches.length);
    },
    [matches.length],
  );

  const afterReplace = () => {
    wrapNext.current = true;
    requestAnimationFrame(() => {
      setRecount((n) => n + 1);
      requestAnimationFrame(() => {
        wrapNext.current = false;
      });
    });
  };
  const replaceCurrent = () => {
    const cur = matches[current];
    if (!replace || !cur) return;
    if (!cur.field) {
      // Las filas de las bases se encuentran pero no se reemplazan desde acá: se pasa a la próxima que sí.
      const n = matches.length;
      for (let k = 1; k < n; k++) {
        if (matches[(current + k) % n].field) {
          scrollPending.current = true;
          setCurrent((current + k) % n);
          return;
        }
      }
      return;
    }
    setReplaced(null);
    if (!replace.one(cur.field, cur.nth, cur.ofField, query, replacement, { matchCase })) {
      go(1);
      return;
    }
    afterReplace();
    scrollPending.current = true;
    // Si el texto nuevo vuelve a coincidir ("gato" → "gatos"), se salta: si no, se quedaría ahí.
    const q = foldQuery(query, { matchCase });
    if (q && foldQuery(replacement, { matchCase }).includes(q)) setCurrent((c) => c + 1);
  };
  const replaceEvery = () => {
    if (!replace || !matches.some((m) => m.field)) return;
    const n = replace.all(query, replacement, { matchCase });
    setReplaced(n);
    if (n) afterReplace();
  };

  const lastStep = useRef(step?.n ?? 0);
  useEffect(() => {
    if (!step || step.n === lastStep.current) return;
    lastStep.current = step.n;
    go(step.dir);
  }, [step, go]);

  const total = matches.length;
  const canReplace = !!replace && replaceOpen;
  /** Hay alguna fuera de las bases (las de las filas de una base no se reemplazan desde la barra). */
  const replaceable = matches.some((m) => m.field);
  return (
    <div className="docs-find-wrap">
      <div className={`docs-find${canReplace ? ' is-replacing' : ''}`} role="search" aria-label={t('label')} data-testid="docs-find">
        <input
          ref={inputRef}
          className="docs-find-input"
          type="text"
          value={query}
          placeholder={t('placeholder')}
          aria-label={t('label')}
          spellCheck={false}
          autoComplete="off"
          onChange={(e) => {
            scrollPending.current = true;
            setCurrent(0);
            setReplaced(null);
            setQuery(e.target.value);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              go(e.shiftKey ? -1 : 1);
            } else if (e.key === 'Escape') {
              e.preventDefault();
              e.stopPropagation();
              onClose();
            }
          }}
        />
        <span className="docs-find-count" aria-live="polite" data-testid="docs-find-count">
          {replaced !== null ? t('replaced', { count: replaced }) : query.trim() ? (total ? t('count', { current: current + 1, total }) : t('none')) : ''}
        </span>
        <button
          type="button"
          className="docs-find-btn"
          aria-label={t('previous')}
          title={t('previous')}
          disabled={!total}
          onClick={() => go(-1)}
        >
          <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true"><path d="M4 10l4-4 4 4" fill="none" stroke="currentColor" strokeWidth="1.5" /></svg>
        </button>
        <button
          type="button"
          className="docs-find-btn"
          aria-label={t('next')}
          title={t('next')}
          disabled={!total}
          onClick={() => go(1)}
        >
          <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true"><path d="M4 6l4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.5" /></svg>
        </button>
        <button
          type="button"
          className="docs-find-btn docs-find-case"
          aria-label={t('matchCase')}
          title={t('matchCase')}
          aria-pressed={matchCase}
          data-testid="docs-find-match-case"
          onClick={() => {
            scrollPending.current = true;
            setCurrent(0);
            setReplaced(null);
            setMatchCase((v) => !v);
          }}
        >
          <span aria-hidden="true">Aa</span>
        </button>
        {replace && (
          <button
            type="button"
            className="docs-find-btn"
            aria-label={t('toggleReplace')}
            title={t('toggleReplace')}
            aria-expanded={replaceOpen}
            data-testid="docs-find-replace-toggle"
            onClick={() => {
              const open = !replaceOpen;
              setReplaceOpen(open);
              setReplaced(null);
              if (open) requestAnimationFrame(() => replaceRef.current?.focus());
              else inputRef.current?.focus();
            }}
          >
            <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true"><path d="M3 6h9l-2.5-2.5M13 10H4l2.5 2.5" fill="none" stroke="currentColor" strokeWidth="1.5" /></svg>
          </button>
        )}
        <button type="button" className="docs-find-btn" aria-label={t('close')} title={t('close')} onClick={onClose}>
          <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true"><path d="M4 4l8 8M12 4l-8 8" fill="none" stroke="currentColor" strokeWidth="1.5" /></svg>
        </button>
        {canReplace && (
          <div className="docs-find-replace" data-testid="docs-find-replace">
            <input
              ref={replaceRef}
              className="docs-find-input"
              type="text"
              value={replacement}
              placeholder={t('replacePlaceholder')}
              aria-label={t('replacePlaceholder')}
              spellCheck={false}
              autoComplete="off"
              onChange={(e) => {
                setReplaced(null);
                setReplacement(e.target.value);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  if (e.metaKey || e.ctrlKey) replaceEvery();
                  else replaceCurrent();
                } else if (e.key === 'Escape') {
                  e.preventDefault();
                  e.stopPropagation();
                  onClose();
                }
              }}
            />
            <button type="button" className="docs-find-text-btn" disabled={!replaceable} onClick={replaceCurrent}>
              {t('replace')}
            </button>
            <button type="button" className="docs-find-text-btn" disabled={!replaceable} onClick={replaceEvery}>
              {t('replaceAll')}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
