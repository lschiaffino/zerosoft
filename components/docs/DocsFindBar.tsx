'use client';

/**
 * Buscar en la página (Cmd+F), como Notion: sin mayúsculas ni tildes, también dentro de toggles
 * cerrados (se abren al llegar). Resalta con la CSS Custom Highlight API, sin tocar el DOM de los
 * bloques editables.
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { useTranslations } from 'next-intl';
import { findInText } from '@/lib/docs-find';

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
}

/** Coincidencias en el título, el texto de cada bloque y las celdas de las tablas, en orden de la página. */
function collect(root: HTMLElement, query: string): Match[] {
  const out: Match[] = [];
  const fields = root.querySelectorAll<HTMLElement>('.docs-title, .docs-editable, .docs-table-cell');
  for (const field of Array.from(fields)) {
    if (out.length >= MAX) break;
    const nodes: Text[] = [];
    const starts: number[] = [];
    let text = '';
    const walker = document.createTreeWalker(field, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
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
    for (const [s, e] of findInText(text, query)) {
      if (out.length >= MAX) break;
      const range = document.createRange();
      const [sn, so] = at(s, false);
      const [en, eo] = at(e, true);
      range.setStart(sn, so);
      range.setEnd(en, eo);
      out.push({ range, blockId });
    }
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
}

export default function DocsFindBar({ rootRef, version, initialQuery, focusSignal, step, reveal, onClose }: DocsFindBarProps) {
  const t = useTranslations('docs.editor.find');
  const [query, setQuery] = useState(initialQuery);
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
    const found = root && query ? collect(root, query) : [];
    setMatches(found);
    setCurrent((c) => (found.length ? Math.min(c, found.length - 1) : 0));
  }, [query, version, rootRef]);

  useEffect(() => clearHighlights, []);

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

  const lastStep = useRef(step?.n ?? 0);
  useEffect(() => {
    if (!step || step.n === lastStep.current) return;
    lastStep.current = step.n;
    go(step.dir);
  }, [step, go]);

  const total = matches.length;
  return (
    <div className="docs-find-wrap">
      <div className="docs-find" role="search" aria-label={t('label')} data-testid="docs-find">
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
          {query.trim() ? (total ? t('count', { current: current + 1, total }) : t('none')) : ''}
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
        <button type="button" className="docs-find-btn" aria-label={t('close')} title={t('close')} onClick={onClose}>
          <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true"><path d="M4 4l8 8M12 4l-8 8" fill="none" stroke="currentColor" strokeWidth="1.5" /></svg>
        </button>
      </div>
    </div>
  );
}
