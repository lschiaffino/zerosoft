'use client';

import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ClipboardEvent, type KeyboardEvent, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent } from 'react';
import { createPortal } from 'react-dom';
import { useLocale, useTranslations } from 'next-intl';
import { useRouter } from '@/i18n/navigation';
import { DOCS_COLOR_NAMES, type DocsBlock } from '@/lib/docs-types';
import { getSelectionOffsets, isCaretOnEdgeLine, setCaretOffset, setSelectionOffsets } from '@/lib/docs-caret';
import {
  applyColor,
  getLinkAt,
  htmlToFlatText,
  insertTextAtOffset,
  isRangeFullyMarked,
  removeHtmlRange,
  serializeEditable,
  splitHtmlAt,
  toggleMark,
  unwrapLink,
  wrapLink,
  type DocsMarkTag,
} from '@/lib/docs-richtext';
import { htmlCellToText, htmlRows, plainCellToHtml } from '@/lib/docs-table-cells';
import { applyRowOrder, isIdentityOrder, tableSortOrder, type TableSortDir } from '@/lib/docs-table-sort';
import { isPageLinkId, pageLinkHref, pageLinkHtml, type PageLinkCandidate } from '@/lib/docs-page-links';
import MentionPopover from './MentionPopover';
import UserMentionPopover, { type DateMentionOption } from './UserMentionPopover';
import { dateLabel, dateMentionHtml, dateSuggestions, localInstant } from '@/lib/docs-dates';
import type { DocsMentionableUser } from '@/lib/docs-types';
import DocsGlyph from './DocsGlyphs';
import {
  clampColWidth,
  deleteCol,
  deleteColWidth,
  deleteRow,
  duplicateCol,
  duplicateColWidth,
  duplicateRow,
  insertCol,
  insertColWidth,
  insertRow,
  moveCol,
  moveColWidth,
  moveRow,
  normalizeColWidths,
  parseGrid,
  pasteGrid,
  TABLE_DEFAULT_COL_WIDTH,
  TABLE_MIN_AUTO_COL_WIDTH,
  TABLE_MAX_COLS as MAX_COLS,
  TABLE_MAX_ROWS as MAX_ROWS,
} from '@/lib/docs-table-ops';
import { bgMatrix, hasTableBg, paintTableBg, tableBgAt, transformTableBg, type TableBgScope } from '@/lib/docs-table-colors';
import { clearCovered, mergeAt, mergeRange, normalizeCellMerges, normalizeMerges, spanGrid, transformMerges, unmergeAt } from '@/lib/docs-table-merge';

const EMPTY: string[][] = [['', ''], ['', '']];
/** Paso del separador de columnas con las flechas del teclado (px). */
const KEY_STEP = 16;
const IS_MAC = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
const MOD_KEY = IS_MAC ? '⌘' : 'Ctrl+';
const SHIFT_KEY = IS_MAC ? '⇧' : 'Shift+';

/** Marcas de formato de una celda, con su atajo. */
const MARKS: { tag: DocsMarkTag; key: 'bold' | 'italic' | 'underline' | 'strikethrough' | 'code' }[] = [
  { tag: 'strong', key: 'bold' },
  { tag: 'em', key: 'italic' },
  { tag: 'u', key: 'underline' },
  { tag: 's', key: 'strikethrough' },
  { tag: 'code', key: 'code' },
];

/**
 * Una celda: un contentEditable con HTML-lite (negrita, cursiva, subrayado, tachado, código y links),
 * como el texto de un bloque. No lo controla React: el DOM se reescribe solo cuando el valor guardado
 * difiere de lo que hay en pantalla (escribir no mueve el cursor).
 */
function TableCell({
  value,
  cellKey,
  label,
  locale,
  readOnly,
  onInput,
  onKeyDown,
  onPaste,
  onFocus,
  onClick,
}: {
  value: string;
  cellKey: string;
  label: string;
  locale: string;
  readOnly?: boolean;
  onInput: (html: string) => void;
  onKeyDown: (e: KeyboardEvent<HTMLDivElement>) => void;
  onPaste: (e: ClipboardEvent<HTMLDivElement>) => void;
  onFocus: () => void;
  onClick: (e: ReactMouseEvent<HTMLDivElement>) => void;
}) {
  const ref = useRef<HTMLDivElement | null>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || serializeEditable(el) === value) return;
    // Un salto de línea al final no se ve sin algo detrás: va un <br> centinela (no es parte del texto).
    el.innerHTML = value.endsWith('\n') ? `${value}<br data-sentinel>` : value;
    // Links a página: atómicos (el cursor no entra, Backspace los borra enteros) y con el href del idioma.
    el.querySelectorAll<HTMLAnchorElement>('a[data-page]').forEach((a) => {
      const id = a.getAttribute('data-page') ?? '';
      if (!isPageLinkId(id)) return;
      a.contentEditable = 'false';
      a.href = `/${locale}${pageLinkHref(id, a.getAttribute('data-row'))}`;
    });
    // Menciones de fecha: atómicas también, con la campana si tienen recordatorio.
    el.querySelectorAll<HTMLElement>('span[data-date]').forEach((span) => {
      span.contentEditable = 'false';
      span.classList.add('docs-date-mention');
      span.classList.toggle('has-reminder', span.hasAttribute('data-remind'));
    });
  }, [value, locale]);
  return (
    <div
      ref={ref}
      className="docs-table-cell"
      data-cell={cellKey}
      role="textbox"
      aria-multiline="true"
      aria-label={label}
      aria-readonly={readOnly || undefined}
      contentEditable={!readOnly}
      suppressContentEditableWarning
      spellCheck
      tabIndex={0}
      onInput={(e) => onInput(serializeEditable(e.currentTarget))}
      onKeyDown={onKeyDown}
      onPaste={onPaste}
      onFocus={onFocus}
      onClick={onClick}
    />
  );
}

/** Tabla copiada como HTML (Google Docs, Word, una web): el texto de cada celda, con sus saltos de línea. */
function htmlTableToGrid(html: string): string[][] | null {
  if (!/<table[\s>]/i.test(html) || typeof DOMParser === 'undefined') return null;
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const table = doc.querySelector('table');
  if (!table) return null;
  const text = (cell: Element) => {
    // Cada párrafo o <br> de la celda es un salto de línea.
    cell.querySelectorAll('br').forEach((br) => br.replaceWith('\n'));
    const parts = [...cell.querySelectorAll('p, div, li')].filter((el) => !el.querySelector('p, div, li'));
    const raw = parts.length > 1 ? parts.map((p) => p.textContent ?? '').join('\n') : cell.textContent ?? '';
    return raw.replace(/ /g, ' ').replace(/[ \t]+/g, ' ').replace(/ ?\n ?/g, '\n').trim();
  };
  const rows = [...table.querySelectorAll('tr')]
    // Solo las filas de esta tabla (no las de una tabla anidada en una celda).
    .filter((tr) => tr.closest('table') === table)
    .map((tr) => [...tr.children].filter((el) => el.tagName === 'TD' || el.tagName === 'TH').map(text))
    .filter((r) => r.length);
  return rows.length ? rows : null;
}

/**
 * Tabla simple como la de Notion: las celdas ajustan el texto y crecen con él (Shift+Enter hace un
 * salto dentro de la celda) y llevan formato (negrita, cursiva, subrayado, tachado, código y links: con
 * los atajos de siempre o con la barra que aparece al seleccionar texto), Enter baja a la fila siguiente (y crea una al final), Tab y Shift+Tab van
 * de celda en celda y las flechas arriba y abajo cambian de fila. El borde derecho de cada columna se
 * arrastra para cambiarle el ancho (doble clic: vuelve al reparto automático). Las filas y las columnas
 * se arrastran de su asa (borde izquierdo de la fila, borde de arriba de la columna) para cambiarlas de lugar. Pegar celdas de una
 * planilla o una tabla copiada llena la grilla desde la celda activa. "+" abajo agrega una fila y "+"
 * a la derecha una columna; insertar, mover, duplicar o borrar en la celda activa y los encabezados
 * están en el menú de opciones de la esquina ("···").
 */
export default function DocsTableBlock({
  block,
  index,
  focused,
  readOnly,
  onChange,
  onKeyDown,
  onFocus,
  pageLinks,
  mentionPageId,
}: {
  block: DocsBlock;
  index: number;
  focused: boolean;
  readOnly?: boolean;
  onChange: (index: number, patch: Partial<DocsBlock>) => void;
  onKeyDown: (index: number, e: KeyboardEvent<HTMLElement>) => void;
  onFocus: (index: number) => void;
  /** `[[` en una celda linkea una página (solo en páginas de Docs). */
  pageLinks?: boolean;
  /** `@` en una celda menciona a una persona o pone una fecha: el id de la página donde se menciona. */
  mentionPageId?: string;
}) {
  const t = useTranslations('docs');
  const locale = useLocale();
  const router = useRouter();
  const rootRef = useRef<HTMLDivElement | null>(null);
  // El editor trabaja siempre con celdas en HTML-lite. Una tabla vieja (texto plano) se muestra convertida
  // y se guarda en el formato nuevo con el primer cambio (`cells: 'html'` va en cada guardado de filas).
  const rows = block.rows?.length ? htmlRows(block) : EMPTY;
  const cols = Math.max(1, ...rows.map((r) => r.length));
  const header = Boolean(block.header_row);
  const headerCol = Boolean(block.header_col);
  // Celda activa: las acciones de fila y columna de la barra actúan sobre ella.
  const [active, setActive] = useState<[number, number]>([0, 0]);
  const ar = Math.min(active[0], rows.length - 1);
  const ac = Math.min(active[1], cols - 1);
  // Anchos mientras se arrastra un borde: se guardan recién al soltar (un solo guardado).
  const [liveWidths, setLiveWidths] = useState<number[] | null>(null);
  const [dragCol, setDragCol] = useState<number | null>(null);
  const savedWidths = normalizeColWidths(block.col_widths, cols);
  const widths = liveWidths && liveWidths.length === cols ? liveWidths : savedWidths;
  const widthOf = (c: number) => (widths ? widths[c] || TABLE_DEFAULT_COL_WIDTH : 0);

  const copy = () => rows.map((r) => Array.from({ length: cols }, (_, c) => r[c] ?? ''));
  const cellAt = (r: number, c: number) => rootRef.current?.querySelector<HTMLDivElement>(`[data-cell="${r}:${c}"]`) ?? null;
  /** Todo cambio de filas sale en HTML-lite y lo dice. */
  // Fondos de celda: una matriz del tamaño de la tabla que acompaña a cada cambio de filas.
  const bg = bgMatrix(block.cell_bg, rows.length, cols);
  const painted = hasTableBg(bg);
  // Celdas combinadas: el ancla se dibuja con rowSpan/colSpan y las tapadas no se dibujan.
  const merges = normalizeMerges(block.cell_merges, rows.length, cols);
  const spans = spanGrid(merges, rows.length, cols);
  const spanOf = (r: number, c: number) => spans[r]?.[c] ?? { covered: false, rowSpan: 1, colSpan: 1, anchor: [r, c] as [number, number] };
  const change = (patch: Partial<DocsBlock>) => {
    if (!patch.rows) return onChange(index, patch);
    const next: Partial<DocsBlock> = { ...patch, cells: 'html' };
    const nextCols = Math.max(1, ...patch.rows.map((r) => r.length));
    // Un cambio de filas que no dijo qué pasa con los fondos (pegar una grilla): quedan donde estaban.
    if (painted && !('cell_bg' in patch)) {
      next.cell_bg = bgMatrix(bg, patch.rows.length, nextCols);
    }
    // Lo mismo con las celdas combinadas (escribir en una celda, pegar): siguen donde estaban.
    if (merges.length && !('cell_merges' in patch)) {
      next.cell_merges = normalizeCellMerges(merges, patch.rows.length, nextCols);
    }
    onChange(index, next);
  };
  /** Una operación de fila o columna, sobre el texto, los fondos y las celdas combinadas a la vez. */
  const both = (op: (matrix: string[][]) => string[][]): Partial<DocsBlock> => {
    if (!merges.length) return { rows: op(rows), ...(painted ? { cell_bg: transformTableBg(bg, op) } : {}) };
    const nextMerges = transformMerges(merges, rows.length, cols, op);
    return {
      rows: clearCovered(op(rows), nextMerges),
      ...(painted ? { cell_bg: transformTableBg(bg, op) } : {}),
      cell_merges: nextMerges.length ? nextMerges : undefined,
    };
  };
  // Rango elegido con Shift+clic (de la celda activa a otra): "Combinar celdas" en el menú lo combina.
  const [range, setRange] = useState<[number, number, number, number] | null>(null);
  const inRange = (r: number, c: number) =>
    range !== null && r >= Math.min(range[0], range[2]) && r <= Math.max(range[0], range[2]) && c >= Math.min(range[1], range[3]) && c <= Math.max(range[1], range[3]);
  const rangeOpen = range !== null;
  useEffect(() => {
    if (!rangeOpen) return;
    // Esc o un clic fuera de la tabla sueltan el rango.
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape' && !menuOpenRef.current) setRange(null);
    };
    const onDown = (e: PointerEvent) => {
      if (!rootRef.current?.contains(e.target as Node | null)) setRange(null);
    };
    document.addEventListener('keydown', onKey, true);
    document.addEventListener('pointerdown', onDown, true);
    return () => {
      document.removeEventListener('keydown', onKey, true);
      document.removeEventListener('pointerdown', onDown, true);
    };
  }, [rangeOpen]);
  const [bgScope, setBgScope] = useState<TableBgScope>('cell');
  /** Entrar a una celda con el teclado deja el cursor al final. */
  const enterCell = (el: HTMLElement) => {
    el.focus();
    // Dentro del último texto (no al final del elemento): así se sabe en qué renglón quedó el cursor.
    setCaretOffset(el, (el.textContent ?? '').length);
  };
  // Selección a reponer después de un cambio de formato (el DOM de la celda se reescribe).
  const pendingSel = useRef<{ r: number; c: number; start: number; end: number } | null>(null);
  // La celda destino de una fila recién agregada aparece en el próximo render: se enfoca después.
  const pendingFocus = useRef<[number, number] | null>(null);
  useEffect(() => {
    const p = pendingFocus.current;
    if (p) {
      const el = cellAt(p[0], p[1]);
      if (el) {
        pendingFocus.current = null;
        enterCell(el);
      }
    }
    const s = pendingSel.current;
    if (s) {
      pendingSel.current = null;
      const el = cellAt(s.r, s.c);
      if (el) {
        el.focus();
        setSelectionOffsets(el, s.start, s.end);
      }
    }
  });
  const focusCell = (row: number, col: number) => {
    // Una celda tapada por una combinación: se entra a su ancla.
    const [r, c] = spans[row]?.[col]?.anchor ?? [row, col];
    const el = cellAt(r, c);
    if (el) enterCell(el);
    else pendingFocus.current = [r, c];
  };

  // Recién creada (vacía y enfocada sin que el foco esté en una celda): a la primera celda.
  const fresh = rows.every((r) => r.every((c) => !c));
  useEffect(() => {
    if (readOnly || !focused || !fresh) return;
    if (rootRef.current?.contains(document.activeElement)) return;
    const first = cellAt(0, 0);
    if (first) enterCell(first);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focused]);

  const addRow = (at = rows.length) => {
    if (rows.length >= MAX_ROWS) return;
    change(both((m) => insertRow(m, at)));
  };
  const addCol = () => {
    if (cols >= MAX_COLS) return;
    change({ ...both((m) => insertCol(m, cols)), col_widths: insertColWidth(savedWidths, cols, cols) });
  };
  const apply = (patch: Partial<DocsBlock>, focus: [number, number]) => {
    change(patch);
    setActive(focus);
    focusCell(focus[0], focus[1]);
  };

  // Menú de opciones (insertar, borrar, encabezados): actúa sobre la celda activa.
  const [menuOpen, setMenuOpen] = useState(false);
  const menuOpenRef = useRef(false);
  menuOpenRef.current = menuOpen;
  const menuRef = useRef<HTMLDivElement | null>(null);
  const menuBtnRef = useRef<HTMLButtonElement | null>(null);
  // Dónde entra el menú: debajo del botón, o arriba si abajo no hay lugar. Nunca más alto que el espacio libre.
  const [menuPlace, setMenuPlace] = useState<{ up: boolean; max: number }>({ up: false, max: 560 });
  const toggleMenu = () => {
    if (!menuOpen) {
      const rect = menuBtnRef.current?.getBoundingClientRect();
      if (rect) {
        const below = window.innerHeight - rect.bottom - 12;
        // Arriba quedan la barra de la app y la de la página.
        const above = rect.top - 108;
        const up = below < 380 && above > below;
        setMenuPlace({ up, max: Math.max(160, Math.min(560, up ? above : below)) });
      }
    }
    setMenuOpen((v) => !v);
  };
  const closeMenu = (toButton: boolean) => {
    setMenuOpen(false);
    if (toButton) menuBtnRef.current?.focus();
  };
  /** Acción del menú: se aplica, el menú se cierra y el foco vuelve a la celda. */
  const act = (patch: Partial<DocsBlock>, focus: [number, number]) => {
    setMenuOpen(false);
    apply(patch, focus);
  };
  /** Ordenar por la columna activa (el encabezado queda arriba); la celda activa acompaña a su fila. */
  const sortBy = (dir: TableSortDir) => {
    const order = tableSortOrder(rows.map((r) => r.map(htmlCellToText)), ac, dir, header, locale);
    if (isIdentityOrder(order)) {
      // Ya estaba ordenada: nada que guardar, el menú se cierra y el foco vuelve a la celda.
      setMenuOpen(false);
      focusCell(ar, ac);
      return;
    }
    act({ ...both((m) => applyRowOrder(m, order)) }, [order.indexOf(ar), ac]);
  };
  /** Mover: el menú queda abierto para seguir moviendo, y la celda activa acompaña a la fila o columna. */
  const move = (patch: Partial<DocsBlock>, to: [number, number]) => {
    change(patch);
    setActive(to);
  };
  useEffect(() => {
    // Al llegar a un borde el botón usado se deshabilita y pierde el foco: pasa a otro del menú.
    // (El navegador deja un rato el foco en el botón ya deshabilitado antes de soltarlo: cuenta como perdido.)
    if (!menuOpen) return;
    const at = document.activeElement;
    if (menuRef.current?.contains(at) && !(at instanceof HTMLButtonElement && at.disabled)) return;
    (menuRef.current?.querySelector<HTMLButtonElement>('button[data-move]:not(:disabled)') ?? menuRef.current?.querySelector<HTMLButtonElement>('button:not(:disabled)'))?.focus();
  }, [menuOpen, ar, ac]);
  useEffect(() => {
    if (!menuOpen) return;
    // Al abrir, el foco entra al menú (flechas y Esc andan enseguida).
    menuRef.current?.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus();
    // Un clic afuera lo cierra.
    const onDown = (e: PointerEvent) => {
      const target = e.target as Node | null;
      if (menuRef.current?.contains(target) || menuBtnRef.current?.contains(target)) return;
      setMenuOpen(false);
    };
    // Esc lo cierra aunque el foco no esté en el menú.
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      setMenuOpen(false);
      menuBtnRef.current?.focus();
    };
    document.addEventListener('pointerdown', onDown, true);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onDown, true);
      document.removeEventListener('keydown', onKey);
    };
  }, [menuOpen]);

  // ---- Formato de las celdas ----
  const setCell = (r: number, c: number, html: string) => {
    const next = copy();
    next[r][c] = html;
    change({ rows: next });
  };
  // `[[` en una celda: el buscador de páginas, como en el texto de un bloque.
  const [mention, setMention] = useState<{ r: number; c: number; query: string; start: number; end: number; style: CSSProperties } | null>(null);
  // `@` en una celda: personas, fechas y recordatorios, como en el texto de un bloque.
  const [at, setAt] = useState<{ r: number; c: number; query: string; start: number; end: number; style: CSSProperties } | null>(null);
  /** Dónde va un buscador: debajo del cursor (o arriba si no hay lugar), sin salirse de la pantalla. */
  const popoverStyle = (el: HTMLElement): CSSProperties => {
    const sel = window.getSelection();
    let rect = sel && sel.rangeCount ? sel.getRangeAt(0).getBoundingClientRect() : null;
    if (!rect || (rect.width === 0 && rect.height === 0)) rect = el.getBoundingClientRect();
    const width = Math.min(260, window.innerWidth - 16);
    const left = Math.max(8, Math.min(rect.left, window.innerWidth - width - 8));
    const below = window.innerHeight - rect.bottom - 8;
    return below >= 280 || below >= rect.top - 8
      ? { position: 'fixed', left, top: rect.bottom + 6, width, maxHeight: Math.max(120, below - 6) }
      : { position: 'fixed', left, bottom: window.innerHeight - rect.top + 6, width, maxHeight: Math.max(120, rect.top - 14) };
  };
  const onCellInput = (r: number, c: number, html: string) => {
    setCell(r, c, html);
    if (readOnly || (!pageLinks && !mentionPageId)) return;
    const el = cellAt(r, c);
    const caret = el ? getSelectionOffsets(el) : null;
    const before = el && caret && caret.start === caret.end ? htmlToFlatText(html).slice(0, caret.end) : null;
    if (!el || !caret || before === null) {
      setMention(null);
      setAt(null);
      return;
    }
    const link = pageLinks ? before.match(/\[\[([^\][]*)$/) : null;
    if (link) {
      setAt(null);
      setMention({ r, c, query: link[1], start: caret.end - link[0].length, end: caret.end, style: popoverStyle(el) });
      return;
    }
    setMention(null);
    // '@' al inicio o tras un espacio. La búsqueda lleva espacios solo si es una fecha ("@recordar mañana 9am").
    const spaced = mentionPageId ? before.match(/(?:^|\s)@([^@\n]{1,40})$/) : null;
    const spacedDate = spaced && /\s/.test(spaced[1]) && dateSuggestions(spaced[1], new Date(), locale).length > 0;
    const person = mentionPageId ? (spacedDate ? spaced : before.match(/(?:^|\s)@([^\s@]*)$/)) : null;
    if (!person) return setAt(null);
    const query = person[1] ?? '';
    setAt({ r, c, query, start: caret.end - query.length - 1, end: caret.end, style: popoverStyle(el) });
  };
  const mentionOpen = mention !== null || at !== null;
  useEffect(() => {
    if (!mentionOpen) return;
    // Un clic fuera del buscador lo cierra (el clic en un resultado no saca el foco de la celda).
    const onDown = (e: PointerEvent) => {
      if ((e.target as HTMLElement | null)?.closest?.('.docs-mention-popover')) return;
      setMention(null);
      setAt(null);
    };
    document.addEventListener('pointerdown', onDown, true);
    return () => document.removeEventListener('pointerdown', onDown, true);
  }, [mentionOpen]);
  const onSelectMention = (page: PageLinkCandidate) => {
    const m = mention;
    setMention(null);
    if (!m) return;
    const html = rows[m.r]?.[m.c] ?? '';
    const title = page.title || t('untitled');
    // Se borra el `[[texto` tipeado y va el link (el título escapado) más un espacio para seguir afuera.
    const [before, after] = splitHtmlAt(removeHtmlRange(html, m.start, m.end), m.start);
    const at = m.start + title.length + 1;
    pendingSel.current = { r: m.r, c: m.c, start: at, end: at };
    setCell(m.r, m.c, `${before}${pageLinkHtml(page.id, title, page.row_id)} ${after}`);
  };
  const onSelectPerson = (user: DocsMentionableUser) => {
    const m = at;
    setAt(null);
    if (!m) return;
    // Se cambia el `@texto` tipeado por `@Nombre ` y el cursor sigue después.
    const insert = `@${user.name ?? user.email} `;
    const end = m.start + insert.length;
    pendingSel.current = { r: m.r, c: m.c, start: end, end };
    setCell(m.r, m.c, insertTextAtOffset(removeHtmlRange(rows[m.r]?.[m.c] ?? '', m.start, m.end), m.start, insert));
    // Aviso a la persona mencionada (el servidor valida que sea del workspace).
    if (mentionPageId) {
      fetch(`/api/docs/pages/${mentionPageId}/mentions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ user_id: user.id }),
      }).catch(() => {});
    }
  };
  /** Fechas que ofrece el buscador de `@` para lo tipeado (hoy, mañana, recordatorios). */
  const atDates = at ? dateSuggestions(at.query, new Date(), locale) : [];
  const atDateLabels: DateMentionOption[] = atDates.map((d) => ({
    key: d.key,
    remind: d.remind,
    label: d.remind
      ? t('mentions.remindAt', { when: dateLabel(d.date, d.time, locale) })
      : d.key === 'today'
        ? t('mentions.today')
        : d.key === 'tomorrow'
          ? t('mentions.tomorrow')
          : dateLabel(d.date, d.time, locale),
    detail: d.remind || d.key === 'date' ? '' : dateLabel(d.date, d.time, locale),
    hint: d.remind ? t('mentions.reminderHint') : undefined,
  }));
  const onSelectDate = (i: number) => {
    const m = at;
    const opt = atDates[i];
    setAt(null);
    if (!m || !opt) return;
    const html = dateMentionHtml({
      date: opt.date,
      time: opt.time,
      remindAt: opt.remind ? localInstant(opt.date, opt.time) : undefined,
      rid: opt.remind ? crypto.randomUUID() : undefined,
      label: dateLabel(opt.date, opt.time, locale),
    });
    const [before, after] = splitHtmlAt(removeHtmlRange(rows[m.r]?.[m.c] ?? '', m.start, m.end), m.start);
    const end = m.start + htmlToFlatText(html).length + 1;
    pendingSel.current = { r: m.r, c: m.c, start: end, end };
    setCell(m.r, m.c, `${before}${html} ${after}`);
  };
  /** Marca (negrita, cursiva…) sobre un tramo de una celda; la selección queda donde estaba. */
  const applyMark = (r: number, c: number, start: number, end: number, tag: DocsMarkTag) => {
    if (end <= start) return;
    const html = rows[r]?.[c] ?? '';
    const next = toggleMark(html, tag, start, end);
    if (next === html) return;
    pendingSel.current = { r, c, start, end };
    setCell(r, c, next);
  };
  // Color del texto seleccionado (o de su fondo): los mismos tonos que en el texto de un bloque.
  const applyCellColor = (r: number, c: number, start: number, end: number, color: string | null) => {
    if (end <= start) return;
    const html = rows[r]?.[c] ?? '';
    const next = applyColor(html, start, end, color);
    pendingSel.current = { r, c, start, end };
    if (next !== html) setCell(r, c, next);
  };
  const [colorOpen, setColorOpen] = useState(false);
  // Barra de formato: aparece con texto seleccionado dentro de una celda.
  const [fmt, setFmt] = useState<{ r: number; c: number; start: number; end: number; top: number; left: number } | null>(null);
  // Cuadro del link (Cmd+K o el botón de la barra): guarda el tramo, porque el foco pasa al campo.
  const [link, setLink] = useState<{ r: number; c: number; start: number; end: number; top: number; left: number; href: string } | null>(null);
  const linkRef = useRef<HTMLDivElement | null>(null);
  const linkInputRef = useRef<HTMLInputElement | null>(null);
  const linkOpen = link !== null;
  useEffect(() => {
    if (readOnly) return;
    const update = () => {
      if (linkOpen) return;
      const sel = window.getSelection();
      const root = rootRef.current;
      if (!sel || sel.rangeCount === 0 || sel.isCollapsed || !root) return setFmt(null);
      const range = sel.getRangeAt(0);
      const node = range.commonAncestorContainer;
      const host = (node.nodeType === Node.ELEMENT_NODE ? (node as Element) : node.parentElement)?.closest<HTMLElement>('[data-cell]');
      if (!host || !root.contains(host)) return setFmt(null);
      const offsets = getSelectionOffsets(host);
      const [r, c] = (host.dataset.cell ?? '').split(':').map(Number);
      if (!offsets || offsets.end <= offsets.start || !Number.isInteger(r) || !Number.isInteger(c)) return setFmt(null);
      const rect = range.getBoundingClientRect();
      const left = Math.max(118, Math.min(window.innerWidth - 118, rect.left + rect.width / 2));
      // Arriba de la selección; si no hay lugar (o tapa la barra de la página), debajo.
      const top = rect.top > 160 ? rect.top - 46 : rect.bottom + 8;
      setFmt({ r, c, start: offsets.start, end: offsets.end, top, left });
    };
    document.addEventListener('selectionchange', update);
    // Al desplazar la página la barra seguiría flotando en su lugar viejo: se recalcula.
    window.addEventListener('scroll', update, true);
    window.addEventListener('resize', update);
    return () => {
      document.removeEventListener('selectionchange', update);
      window.removeEventListener('scroll', update, true);
      window.removeEventListener('resize', update);
    };
  }, [readOnly, linkOpen]);
  const fmtOpen = fmt !== null;
  useEffect(() => {
    if (!fmtOpen) setColorOpen(false);
  }, [fmtOpen]);
  useEffect(() => {
    if (!colorOpen) return;
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopPropagation();
      setColorOpen(false);
    };
    const onDown = (e: PointerEvent) => {
      if (!(e.target as HTMLElement | null)?.closest?.('.docs-table-format')) setColorOpen(false);
    };
    document.addEventListener('keydown', onKey, true);
    document.addEventListener('pointerdown', onDown, true);
    return () => {
      document.removeEventListener('keydown', onKey, true);
      document.removeEventListener('pointerdown', onDown, true);
    };
  }, [colorOpen]);
  const openLink = (at: { r: number; c: number; start: number; end: number; top: number; left: number }) => {
    const html = rows[at.r]?.[at.c] ?? '';
    setFmt(null);
    setLink({ ...at, href: getLinkAt(html, at.start, at.end)?.href ?? '' });
  };
  const closeLink = (restore: boolean) => {
    const d = link;
    setLink(null);
    if (d && restore) pendingSel.current = { r: d.r, c: d.c, start: d.start, end: d.end };
  };
  const applyLink = (value: string) => {
    const d = link;
    if (!d) return;
    const html = rows[d.r]?.[d.c] ?? '';
    const href = value.trim();
    // Sin esquema se asume https (como en el texto de un bloque, wrapLink sanea el resto).
    const full = href && !/^[a-z][a-z0-9+.-]*:/i.test(href) && !href.startsWith('/') && !href.startsWith('#') ? `https://${href}` : href;
    const next = full ? wrapLink(html, d.start, d.end, full) : html;
    setLink(null);
    pendingSel.current = { r: d.r, c: d.c, start: d.end, end: d.end };
    if (next !== html) setCell(d.r, d.c, next);
  };
  const removeLink = () => {
    const d = link;
    if (!d) return;
    const html = rows[d.r]?.[d.c] ?? '';
    const at = getLinkAt(html, d.start, d.end);
    const next = at ? unwrapLink(html, at.start, at.end) : unwrapLink(html, d.start, d.end);
    setLink(null);
    pendingSel.current = { r: d.r, c: d.c, start: d.start, end: d.end };
    if (next !== html) setCell(d.r, d.c, next);
  };
  useEffect(() => {
    if (!linkOpen) return;
    linkInputRef.current?.focus();
    linkInputRef.current?.select();
    // Un clic afuera lo cierra.
    const onDown = (e: PointerEvent) => {
      if (linkRef.current?.contains(e.target as Node | null)) return;
      setLink(null);
    };
    document.addEventListener('pointerdown', onDown, true);
    return () => document.removeEventListener('pointerdown', onDown, true);
  }, [linkOpen]);

  const onCellKey = (e: KeyboardEvent<HTMLDivElement>, r: number, c: number) => {
    if (e.nativeEvent.isComposing) return;
    const el = e.currentTarget;
    const mod = e.metaKey || e.ctrlKey;
    if (mod && !e.altKey && !readOnly) {
      const key = e.key.toLowerCase();
      const tag: DocsMarkTag | null = !e.shiftKey
        ? key === 'b' ? 'strong' : key === 'i' ? 'em' : key === 'u' ? 'u' : key === 'e' ? 'code' : null
        : key === 's' || key === 'x' ? 's' : null;
      const offsets = tag || (key === 'k' && !e.shiftKey) ? getSelectionOffsets(el) : null;
      if (tag) {
        // Siempre se queda en la celda: sin selección no hace nada (y no llega al navegador ni al editor).
        e.preventDefault();
        e.stopPropagation();
        if (offsets && offsets.end > offsets.start) applyMark(r, c, offsets.start, offsets.end, tag);
        return;
      }
      if (key === 'k' && !e.shiftKey && offsets && offsets.end > offsets.start) {
        e.preventDefault();
        e.stopPropagation();
        const rect = window.getSelection()?.getRangeAt(0).getBoundingClientRect() ?? el.getBoundingClientRect();
        openLink({ r, c, start: offsets.start, end: offsets.end, top: rect.bottom + 8, left: Math.max(150, Math.min(window.innerWidth - 150, rect.left + rect.width / 2)) });
        return;
      }
    }
    if (e.key === 'Enter' && !mod) {
      e.preventDefault();
      e.stopPropagation();
      if (e.shiftKey) {
        // Shift+Enter: salto de línea dentro de la celda.
        if (readOnly) return;
        const offsets = getSelectionOffsets(el) ?? { start: 0, end: 0 };
        const html = serializeEditable(el);
        const base = offsets.end > offsets.start ? removeHtmlRange(html, offsets.start, offsets.end) : html;
        pendingSel.current = { r, c, start: offsets.start + 1, end: offsets.start + 1 };
        setCell(r, c, insertTextAtOffset(base, offsets.start, '\n'));
        return;
      }
      // Enter se queda en la tabla: baja una fila (al final, crea una). Desde una celda combinada, debajo de toda ella.
      const below = r + spanOf(r, c).rowSpan;
      if (below >= rows.length) addRow();
      focusCell(below, c);
      return;
    }
    if (e.key === 'Tab') {
      e.preventDefault();
      e.stopPropagation();
      // De celda en celda en orden de lectura, salteando las tapadas por una combinación.
      const step = e.shiftKey ? -1 : 1;
      for (let k = r * cols + c + step; k >= 0 && k < rows.length * cols; k += step) {
        const [nr, nc] = [Math.floor(k / cols), k % cols];
        if (spanOf(nr, nc).covered) continue;
        focusCell(nr, nc);
        return;
      }
      if (!e.shiftKey) {
        addRow();
        focusCell(rows.length, 0);
      }
      return;
    }
    if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && !e.shiftKey && !e.altKey && !mod) {
      const up = e.key === 'ArrowUp';
      const collapsed = window.getSelection()?.isCollapsed ?? true;
      // Con el cursor en el primer (o último) renglón de la celda cambia de fila; si no, se mueve adentro.
      if (!collapsed || !isCaretOnEdgeLine(el, up ? -1 : 1)) {
        e.stopPropagation();
        return;
      }
      const next = up ? r - 1 : r + spanOf(r, c).rowSpan;
      if (next >= 0 && next < rows.length) {
        e.preventDefault();
        e.stopPropagation();
        focusCell(next, c);
        return;
      }
      // Primera o última fila: sale de la tabla (lo maneja el editor).
      onKeyDown(index, e);
      return;
    }
    // Esc y Cmd+Enter (salir de la tabla) los maneja el editor. Lo demás es escribir en la celda: no
    // llega al editor, que lo tomaría por el texto de un bloque (Backspace al inicio, "/", Markdown).
    if (e.key === 'Escape' || (e.key === 'Enter' && mod)) {
      onKeyDown(index, e);
      return;
    }
    // Deshacer y rehacer suben al editor (su historial cubre la tabla).
    const key = e.key.toLowerCase();
    if (mod && (key === 'z' || key === 'y')) return;
    e.stopPropagation();
  };

  const onCellPaste = (e: ClipboardEvent<HTMLDivElement>, r: number, c: number) => {
    if (readOnly) return;
    e.stopPropagation();
    const plain = e.clipboardData.getData('text/plain');
    const grid = parseGrid(plain) ?? htmlTableToGrid(e.clipboardData.getData('text/html'));
    e.preventDefault();
    if (!grid || (grid.length === 1 && grid[0].length === 1)) {
      // Texto común (o una sola celda): entra como texto donde está el cursor, sin el formato de origen.
      const el = e.currentTarget;
      const text = grid ? grid[0][0] : plain.replace(/\r\n?/g, '\n');
      if (!text) return;
      const offsets = getSelectionOffsets(el) ?? { start: 0, end: 0 };
      const html = serializeEditable(el);
      const base = offsets.end > offsets.start ? removeHtmlRange(html, offsets.start, offsets.end) : html;
      const at = offsets.start + text.length;
      pendingSel.current = { r, c, start: at, end: at };
      setCell(r, c, insertTextAtOffset(base, offsets.start, text));
      return;
    }
    // Lo pegado es texto: se escapa al entrar a la grilla.
    const next = pasteGrid(rows, r, c, grid.map((line) => line.map(plainCellToHtml)));
    const nextCols = next[0]?.length ?? cols;
    let nextWidths = savedWidths;
    for (let k = cols; nextWidths && k < nextCols; k++) nextWidths = insertColWidth(nextWidths, k, k);
    // Las combinaciones que toca lo pegado se separan: cada valor pegado queda a la vista en su celda.
    const pr2 = r + grid.length - 1;
    const pc2 = c + Math.max(...grid.map((line) => line.length)) - 1;
    const keptMerges = merges.filter(([mr, mc, rs, cs]) => mr > pr2 || mr + rs - 1 < r || mc > pc2 || mc + cs - 1 < c);
    change({
      rows: next,
      ...(nextWidths ? { col_widths: nextWidths } : {}),
      ...(merges.length ? { cell_merges: normalizeCellMerges(keptMerges, next.length, nextCols) } : {}),
    });
  };

  // ---- Ancho de columnas ----
  /** Ancho en pantalla de cada columna (para fijarlos todos al primer arrastre). */
  /** Una celda sin combinar de cada columna (con celdas combinadas, la primera fila puede no tenerlas todas). */
  const columnCell = (c: number) =>
    [...(rootRef.current?.querySelectorAll<HTMLTableCellElement>(`tbody > tr > [data-col="${c}"]`) ?? [])].find((el) => el.colSpan === 1) ?? null;
  const measure = (): number[] => Array.from({ length: cols }, (_, c) => clampColWidth(columnCell(c)?.offsetWidth ?? TABLE_DEFAULT_COL_WIDTH));
  const currentWidths = () => (widths ? Array.from({ length: cols }, (_, c) => widthOf(c)) : measure());
  const drag = useRef<{ col: number; x: number; start: number[] } | null>(null);
  const onResizeDown = (e: ReactPointerEvent<HTMLSpanElement>, c: number) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const start = currentWidths();
    drag.current = { col: c, x: e.clientX, start };
    setLiveWidths(start);
    setDragCol(c);
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const onResizeMove = (e: ReactPointerEvent<HTMLSpanElement>) => {
    const d = drag.current;
    if (!d) return;
    const next = [...d.start];
    next[d.col] = clampColWidth(d.start[d.col] + (e.clientX - d.x));
    setLiveWidths(next);
  };
  const onResizeUp = (e: ReactPointerEvent<HTMLSpanElement>) => {
    const d = drag.current;
    if (!d) return;
    drag.current = null;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
    const next = [...d.start];
    next[d.col] = clampColWidth(d.start[d.col] + (e.clientX - d.x));
    setLiveWidths(null);
    setDragCol(null);
    // Un clic sin mover no cambia nada (y no guarda).
    if (next[d.col] !== d.start[d.col]) onChange(index, { col_widths: next });
  };
  const onResizeKey = (e: KeyboardEvent<HTMLSpanElement>, c: number) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    e.preventDefault();
    e.stopPropagation();
    const next = currentWidths();
    next[c] = clampColWidth(next[c] + (e.key === 'ArrowRight' ? KEY_STEP : -KEY_STEP));
    onChange(index, { col_widths: next });
  };
  const resetWidths = () => {
    setLiveWidths(null);
    if (savedWidths) onChange(index, { col_widths: undefined });
  };

  // ---- Arrastrar filas y columnas ----
  // Cada fila tiene un asa en su borde izquierdo y cada columna una en su borde de arriba (se ven al
  // pasar por la fila o la columna, o con la celda activa). Con el teclado se mueve desde el menú.
  const [hover, setHover] = useState<[number, number] | null>(null);
  const [moving, setMoving] = useState<{ kind: 'row' | 'col'; from: number; to: number } | null>(null);
  const movingRef = useRef<{ kind: 'row' | 'col'; from: number; to: number; x: number; y: number; moved: boolean } | null>(null);
  /** Fila o columna bajo el puntero (la más cercana si quedó afuera de la tabla). */
  const indexUnder = (kind: 'row' | 'col', x: number, y: number): number => {
    const trs = [...(rootRef.current?.querySelectorAll<HTMLTableRowElement>('tbody > tr') ?? [])];
    if (kind === 'row') {
      for (let i = 0; i < trs.length; i++) if (y < trs[i].getBoundingClientRect().bottom) return i;
      return Math.max(0, trs.length - 1);
    }
    for (let i = 0; i < cols; i++) {
      const right = columnCell(i)?.getBoundingClientRect().right;
      if (right !== undefined && x < right) return i;
    }
    return Math.max(0, cols - 1);
  };
  const onGripDown = (e: ReactPointerEvent<HTMLElement>, kind: 'row' | 'col', from: number) => {
    if (e.button !== 0) return;
    // El asa no le saca el foco a la celda ni arranca una selección de texto.
    e.preventDefault();
    movingRef.current = { kind, from, to: from, x: e.clientX, y: e.clientY, moved: false };
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const onGripMove = (e: ReactPointerEvent<HTMLElement>) => {
    const d = movingRef.current;
    if (!d) return;
    // Unos píxeles de tolerancia: un clic con pulso no es un arrastre.
    if (!d.moved && Math.abs(e.clientX - d.x) + Math.abs(e.clientY - d.y) < 4) return;
    d.moved = true;
    d.to = indexUnder(d.kind, e.clientX, e.clientY);
    setMoving({ kind: d.kind, from: d.from, to: d.to });
  };
  const endGrip = (e: ReactPointerEvent<HTMLElement>, commit: boolean) => {
    const d = movingRef.current;
    if (!d) return;
    movingRef.current = null;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
    setMoving(null);
    if (!d.moved) {
      // Un clic en el asa deja activa esa fila o columna (el menú de opciones actúa sobre ella).
      if (commit) focusCell(d.kind === 'row' ? d.from : ar, d.kind === 'row' ? ac : d.from);
      return;
    }
    if (!commit || d.to === d.from) return;
    if (d.kind === 'row') {
      change({ ...both((m) => moveRow(m, d.from, d.to)) });
      setActive([d.to, ac]);
    } else {
      change({ ...both((m) => moveCol(m, d.from, d.to)), col_widths: moveColWidth(savedWidths, cols, d.from, d.to) });
      setActive([ar, d.to]);
    }
  };
  const isMoving = moving !== null;
  useEffect(() => {
    if (!isMoving) return;
    // Esc suelta sin mover.
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopPropagation();
      movingRef.current = null;
      setMoving(null);
    };
    document.addEventListener('keydown', onKey, true);
    return () => document.removeEventListener('keydown', onKey, true);
  }, [isMoving]);
  /** Clases de una celda mientras se arrastra: la que se lleva y dónde va a caer. */
  const dragClass = (r: number, c: number): string => {
    if (!moving) return '';
    const at = moving.kind === 'row' ? r : c;
    if (at === moving.from) return ' is-moving';
    if (at !== moving.to) return '';
    const before = moving.to < moving.from;
    return moving.kind === 'row' ? (before ? ' drop-above' : ' drop-below') : before ? ' drop-left' : ' drop-right';
  };

  const total = widths ? widths.reduce((sum, _, c) => sum + widthOf(c), 0) : 0;
  /** Por columna, la primera fila donde termina una celda dibujada (ahí va su separador para el teclado). */
  const resizeRow = Array.from({ length: cols }, (_, k) => {
    for (let r = 0; r < rows.length; r++) {
      for (let c = 0; c <= k; c++) {
        const sp = spanOf(r, c);
        if (!sp.covered && c + sp.colSpan - 1 === k) return r;
      }
    }
    return -1;
  });
  // Combinar desde el menú: el rango de Shift+clic, o la celda activa con la de al lado o la de abajo.
  const activeSpan = spanOf(ar, ac);
  const [anchorR, anchorC] = activeSpan.anchor;
  const anchorSpan = spanOf(anchorR, anchorC);
  const activeMerge = mergeAt(merges, ar, ac);
  const rangeIsMany = range !== null && (range[0] !== range[2] || range[1] !== range[3]);
  const doMerge = (r1: number, c1: number, r2: number, c2: number) => {
    const res = mergeRange(rows, merges, r1, c1, r2, c2);
    setRange(null);
    // El foco va al ancla de la combinación nueva (si el rango creció, no es la esquina elegida).
    const made = res.merges[res.merges.length - 1];
    act({ rows: res.rows, cell_merges: res.merges.length ? res.merges : undefined }, made ? [made[0], made[1]] : [Math.min(r1, r2), Math.min(c1, c2)]);
  };

  return (
    <div
      className={`docs-table-wrap${header ? ' has-header' : ''}${widths ? ' has-widths' : ''}${moving ? ` is-dragging-${moving.kind}` : ''}`}
      data-index={index}
      ref={rootRef}
      onMouseLeave={() => setHover(null)}
    >
      <div className="docs-table-scroll">
        {/* Sin anchos propios las columnas se reparten la página, con un mínimo: si son muchas (o en el teléfono), la tabla se desplaza dentro del bloque. */}
        <table className="docs-table" style={widths ? { width: total } : { minWidth: cols * TABLE_MIN_AUTO_COL_WIDTH }}>
          {widths && (
            <colgroup>
              {Array.from({ length: cols }, (_, c) => (
                <col key={c} style={{ width: widthOf(c) }} />
              ))}
            </colgroup>
          )}
          <tbody>
            {rows.map((row, r) => (
              <tr key={r}>
                {Array.from({ length: cols }, (_, c) => {
                  const span = spanOf(r, c);
                  // Tapada por una celda combinada: la dibuja su ancla.
                  if (span.covered) return null;
                  const lastCol = c + span.colSpan - 1;
                  const isColHead = header && r === 0;
                  const isRowHead = headerCol && c === 0 && !isColHead;
                  const Cell = isColHead || isRowHead ? 'th' : 'td';
                  const value = row[c] ?? '';
                  const cls = `${dragClass(r, c)}${inRange(r, c) ? ' is-in-range' : ''}`.trim();
                  return (
                    <Cell
                      key={c}
                      scope={isColHead ? 'col' : isRowHead ? 'row' : undefined}
                      rowSpan={span.rowSpan > 1 ? span.rowSpan : undefined}
                      colSpan={span.colSpan > 1 ? span.colSpan : undefined}
                      data-col={c}
                      data-merged={span.rowSpan > 1 || span.colSpan > 1 ? '' : undefined}
                      className={cls || undefined}
                      data-color={bg[r]?.[c] ? `${bg[r][c]}_bg` : undefined}
                      onMouseEnter={readOnly ? undefined : () => setHover([r, c])}
                      // Shift+clic elige un rango desde la celda activa (para combinarlo desde el menú).
                      onMouseDownCapture={(e) => {
                        // En la misma celda, Shift+clic sigue extendiendo la selección de texto.
                        if (readOnly || !e.shiftKey || e.button !== 0 || (r === ar && c === ac)) return;
                        e.preventDefault();
                        e.stopPropagation();
                        setRange([ar, ac, r, c]);
                      }}
                      // Un clic en el aire de una celda más baja que su fila también entra a escribir.
                      onMouseDown={(e) => {
                        if (e.target !== e.currentTarget) return;
                        e.preventDefault();
                        const el = cellAt(r, c);
                        if (el) enterCell(el);
                      }}
                    >
                      {!readOnly && c === 0 && (
                        <span
                          // Solo para el puntero: con el teclado, mover está en el menú de opciones.
                          aria-hidden="true"
                          className={`docs-table-grip docs-table-grip-row${hover?.[0] === r || (moving?.kind === 'row' && moving.from === r) ? ' is-on' : ''}${ar === r ? ' is-active' : ''}`}
                          data-testid={`docs-table-grip-row-${r}`}
                          title={t('editor.table.dragHint')}
                          onPointerDown={(e) => onGripDown(e, 'row', r)}
                          onPointerMove={onGripMove}
                          onPointerUp={(e) => endGrip(e, true)}
                          onPointerCancel={(e) => endGrip(e, false)}
                        />
                      )}
                      {!readOnly && r === 0 && (
                        <span
                          // Solo para el puntero: con el teclado, mover está en el menú de opciones.
                          aria-hidden="true"
                          className={`docs-table-grip docs-table-grip-col${hover?.[1] === c || (moving?.kind === 'col' && moving.from === c) ? ' is-on' : ''}${ac === c ? ' is-active' : ''}`}
                          data-testid={`docs-table-grip-col-${c}`}
                          title={t('editor.table.dragHint')}
                          onPointerDown={(e) => onGripDown(e, 'col', c)}
                          onPointerMove={onGripMove}
                          onPointerUp={(e) => endGrip(e, true)}
                          onPointerCancel={(e) => endGrip(e, false)}
                        />
                      )}
                      <TableCell
                        value={value}
                        cellKey={`${r}:${c}`}
                        label={t('editor.table.cell', { row: r + 1, col: c + 1 })}
                        readOnly={readOnly}
                        locale={locale}
                        onInput={(html) => onCellInput(r, c, html)}
                        onKeyDown={(e) => onCellKey(e, r, c)}
                        onPaste={(e) => onCellPaste(e, r, c)}
                        onFocus={() => {
                          setActive([r, c]);
                          setRange(null);
                          onFocus(index);
                          if (mention && (mention.r !== r || mention.c !== c)) setMention(null);
                          if (at && (at.r !== r || at.c !== c)) setAt(null);
                        }}
                        onClick={(e) => {
                          const a = (e.target as HTMLElement).closest('a');
                          // Un link a página navega (con Cmd o Ctrl, en otra pestaña), como en el texto de un bloque.
                          const pageId = a?.getAttribute('data-page');
                          if (a && pageId && isPageLinkId(pageId)) {
                            e.preventDefault();
                            const href = pageLinkHref(pageId, a.getAttribute('data-row'));
                            if (e.metaKey || e.ctrlKey) window.open(`/${locale}${href}`, '_blank', 'noopener');
                            else router.push(href);
                            return;
                          }
                          // Un link de la celda se abre con Cmd o Ctrl+clic (un clic solo pone el cursor).
                          if (!a || !(e.metaKey || e.ctrlKey)) return;
                          e.preventDefault();
                          window.open(a.getAttribute('href') ?? '', '_blank', 'noopener,noreferrer');
                        }}
                      />
                      {!readOnly && (
                        <span
                          // El borde derecho de una celda combinada cambia el ancho de su última columna.
                          className={`docs-table-resize${dragCol === lastCol ? ' dragging' : ''}`}
                          data-testid={r === resizeRow[lastCol] ? `docs-table-resize-${lastCol}` : undefined}
                          // Solo uno por columna entra en el orden del teclado: el de la primera fila donde termina una celda.
                          {...(r === resizeRow[lastCol]
                            ? {
                                role: 'separator',
                                tabIndex: 0,
                                'aria-orientation': 'vertical' as const,
                                'aria-label': t('editor.table.resizeColumn', { col: lastCol + 1 }),
                                'aria-valuenow': widths ? widthOf(lastCol) : undefined,
                                title: t('editor.table.resizeHint'),
                                onKeyDown: (e: KeyboardEvent<HTMLSpanElement>) => onResizeKey(e, lastCol),
                              }
                            : { 'aria-hidden': true })}
                          onPointerDown={(e) => onResizeDown(e, lastCol)}
                          onPointerMove={onResizeMove}
                          onPointerUp={onResizeUp}
                          onPointerCancel={onResizeUp}
                          onDoubleClick={resetWidths}
                        />
                      )}
                    </Cell>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
        {!readOnly && (
          <button type="button" className="docs-table-addcol" aria-label={t('editor.table.addColumn')} title={t('editor.table.addColumn')} onClick={addCol} disabled={cols >= MAX_COLS}>
            +
          </button>
        )}
      </div>
      {!readOnly && (
        <div className="docs-table-foot">
          <button
            type="button"
            className="docs-table-addrow"
            data-testid="docs-table-add-row"
            aria-label={t('editor.table.addRow')}
            title={t('editor.table.addRow')}
            onClick={() => addRow()}
            disabled={rows.length >= MAX_ROWS}
          >
            +
          </button>
          {/* Insertar, borrar y encabezados: en un menú, sobre la celda activa. Una página con varias
              tablas no muestra una barra de botones debajo de cada una. */}
          <button
            type="button"
            ref={menuBtnRef}
            className="docs-table-more"
            data-testid="docs-table-menu"
            aria-label={t('editor.table.actions')}
            title={t('editor.table.actions')}
            aria-haspopup="menu"
            aria-expanded={menuOpen}
            onClick={toggleMenu}
          >
            <DocsGlyph name="more" size={16} />
          </button>
          {menuOpen && (
            <div
              className={`docs-menu docs-table-menu${menuPlace.up ? ' is-up' : ''}`}
              style={{ maxHeight: menuPlace.max }}
              role="menu"
              ref={menuRef}
              aria-label={t('editor.table.actions')}
              onKeyDown={(e) => {
                const items = [...(menuRef.current?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') ?? [])];
                const at = items.indexOf(document.activeElement as HTMLButtonElement);
                if (e.key === 'Escape') {
                  e.preventDefault();
                  e.stopPropagation();
                  closeMenu(true);
                } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                  e.preventDefault();
                  e.stopPropagation();
                  items[(at + (e.key === 'ArrowDown' ? 1 : items.length - 1)) % items.length]?.focus();
                } else if (e.key === 'Tab') {
                  closeMenu(false);
                }
              }}
            >
              <p className="docs-table-menu-where">
                {rangeIsMany && range
                  ? t('editor.table.cellRange', {
                      from: t('editor.table.cell', { row: Math.min(range[0], range[2]) + 1, col: Math.min(range[1], range[3]) + 1 }),
                      to: t('editor.table.cell', { row: Math.max(range[0], range[2]) + 1, col: Math.max(range[1], range[3]) + 1 }),
                    })
                  : t('editor.table.cell', { row: ar + 1, col: ac + 1 })}
              </p>
              <button type="button" role="menuitem" className="docs-menu-item" data-testid="docs-table-row-above" onClick={() => act({ ...both((m) => insertRow(m, ar)) }, [ar, ac])} disabled={rows.length >= MAX_ROWS}>
                {t('editor.table.rowAbove')}
              </button>
              <button type="button" role="menuitem" className="docs-menu-item" data-testid="docs-table-row-below" onClick={() => act({ ...both((m) => insertRow(m, anchorR + anchorSpan.rowSpan)) }, [anchorR + anchorSpan.rowSpan, ac])} disabled={rows.length >= MAX_ROWS}>
                {t('editor.table.rowBelow')}
              </button>
              <button
                type="button"
                role="menuitem"
                className="docs-menu-item"
                data-testid="docs-table-col-left"
                onClick={() => act({ ...both((m) => insertCol(m, ac)), col_widths: insertColWidth(savedWidths, cols, ac) }, [ar, ac])}
                disabled={cols >= MAX_COLS}
              >
                {t('editor.table.colLeft')}
              </button>
              <button
                type="button"
                role="menuitem"
                className="docs-menu-item"
                data-testid="docs-table-col-right"
                onClick={() => act({ ...both((m) => insertCol(m, anchorC + anchorSpan.colSpan)), col_widths: insertColWidth(savedWidths, cols, anchorC + anchorSpan.colSpan) }, [ar, anchorC + anchorSpan.colSpan])}
                disabled={cols >= MAX_COLS}
              >
                {t('editor.table.colRight')}
              </button>
              <div className="docs-menu-divider" role="separator" />
              {rangeIsMany && range ? (
                <button type="button" role="menuitem" className="docs-menu-item" data-testid="docs-table-merge" onClick={() => doMerge(range[0], range[1], range[2], range[3])}>
                  {t('editor.table.mergeCells')}
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    role="menuitem"
                    className="docs-menu-item"
                    data-testid="docs-table-merge-right"
                    title={t('editor.table.mergeHint')}
                    onClick={() => doMerge(anchorR, anchorC, anchorR + anchorSpan.rowSpan - 1, anchorC + anchorSpan.colSpan)}
                    disabled={anchorC + anchorSpan.colSpan >= cols}
                  >
                    {t('editor.table.mergeRight')}
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    className="docs-menu-item"
                    data-testid="docs-table-merge-down"
                    onClick={() => doMerge(anchorR, anchorC, anchorR + anchorSpan.rowSpan, anchorC + anchorSpan.colSpan - 1)}
                    disabled={anchorR + anchorSpan.rowSpan >= rows.length}
                  >
                    {t('editor.table.mergeDown')}
                  </button>
                </>
              )}
              {activeMerge && (
                <button
                  type="button"
                  role="menuitem"
                  className="docs-menu-item"
                  data-testid="docs-table-unmerge"
                  onClick={() => {
                    const next = unmergeAt(merges, ar, ac);
                    act({ cell_merges: next.length ? next : undefined }, [anchorR, anchorC]);
                  }}
                >
                  {t('editor.table.unmergeCells')}
                </button>
              )}
              <div className="docs-menu-divider" role="separator" />
              <p className="docs-table-menu-where" id={`docs-table-bg-${block.id}`}>{t('editor.colors.background')}</p>
              <div className="docs-table-bg-scope" role="group" aria-labelledby={`docs-table-bg-${block.id}`}>
                {(['cell', 'row', 'col'] as const).map((scope) => (
                  <button
                    key={scope}
                    type="button"
                    role="menuitemradio"
                    aria-checked={bgScope === scope}
                    className={`docs-table-bg-scope-item${bgScope === scope ? ' is-on' : ''}`}
                    data-testid={`docs-table-bg-scope-${scope}`}
                    onClick={() => setBgScope(scope)}
                  >
                    {t(`editor.table.bg.${scope}`)}
                  </button>
                ))}
              </div>
              <div className="docs-table-bg-colors" role="group" aria-labelledby={`docs-table-bg-${block.id}`}>
                {(['', ...DOCS_COLOR_NAMES] as const).map((color) => {
                  const on = tableBgAt(bg, bgScope, ar, ac) === color;
                  const name = color ? t(`editor.colors.bg_${color}`) : t('editor.table.bg.none');
                  return (
                    <button
                      key={color || 'none'}
                      type="button"
                      role="menuitemradio"
                      aria-checked={on}
                      aria-label={name}
                      title={name}
                      className={`docs-table-bg-color${on ? ' is-on' : ''}`}
                      data-testid={`docs-table-bg-${color || 'none'}`}
                      onClick={() => {
                        const next = paintTableBg(bg, bgScope, ar, ac, color);
                        act({ cell_bg: hasTableBg(next) ? next : undefined }, [ar, ac]);
                      }}
                    >
                      <span className="docs-color-swatch" data-color={color ? `${color}_bg` : 'default'} aria-hidden="true" />
                    </button>
                  );
                })}
              </div>
              <div className="docs-menu-divider" role="separator" />
              <button type="button" role="menuitem" className="docs-menu-item" data-testid="docs-table-move-row-up" data-move="" onClick={() => move({ ...both((m) => moveRow(m, ar, ar - 1)) }, [ar - 1, ac])} disabled={ar <= 0}>
                {t('editor.table.moveRowUp')}
              </button>
              <button type="button" role="menuitem" className="docs-menu-item" data-testid="docs-table-move-row-down" data-move="" onClick={() => move({ ...both((m) => moveRow(m, ar, ar + 1)) }, [ar + 1, ac])} disabled={ar >= rows.length - 1}>
                {t('editor.table.moveRowDown')}
              </button>
              <button type="button" role="menuitem" className="docs-menu-item" data-testid="docs-table-move-col-left" data-move="" onClick={() => move({ ...both((m) => moveCol(m, ac, ac - 1)), col_widths: moveColWidth(savedWidths, cols, ac, ac - 1) }, [ar, ac - 1])} disabled={ac <= 0}>
                {t('editor.table.moveColLeft')}
              </button>
              <button type="button" role="menuitem" className="docs-menu-item" data-testid="docs-table-move-col-right" data-move="" onClick={() => move({ ...both((m) => moveCol(m, ac, ac + 1)), col_widths: moveColWidth(savedWidths, cols, ac, ac + 1) }, [ar, ac + 1])} disabled={ac >= cols - 1}>
                {t('editor.table.moveColRight')}
              </button>
              <div className="docs-menu-divider" role="separator" />
              {/* Con celdas combinadas no se ordena: una combinación que cruza filas se rompería. */}
              <button type="button" role="menuitem" className="docs-menu-item" data-testid="docs-table-sort-asc" onClick={() => sortBy('asc')} disabled={merges.length > 0 || rows.length - (header ? 1 : 0) < 2}>
                {t('editor.table.sortAsc')}
              </button>
              <button type="button" role="menuitem" className="docs-menu-item" data-testid="docs-table-sort-desc" onClick={() => sortBy('desc')} disabled={merges.length > 0 || rows.length - (header ? 1 : 0) < 2}>
                {t('editor.table.sortDesc')}
              </button>
              <div className="docs-menu-divider" role="separator" />
              <button type="button" role="menuitem" className="docs-menu-item" data-testid="docs-table-dup-row" onClick={() => act({ ...both((m) => duplicateRow(m, ar)) }, [ar + 1, ac])} disabled={rows.length >= MAX_ROWS}>
                {t('editor.table.duplicateRow')}
              </button>
              <button type="button" role="menuitem" className="docs-menu-item" data-testid="docs-table-dup-col" onClick={() => act({ ...both((m) => duplicateCol(m, ac)), col_widths: duplicateColWidth(savedWidths, cols, ac) }, [ar, ac + 1])} disabled={cols >= MAX_COLS}>
                {t('editor.table.duplicateColumn')}
              </button>
              <div className="docs-menu-divider" role="separator" />
              <button
                type="button"
                role="menuitem"
                className="docs-menu-item docs-menu-danger"
                data-testid="docs-table-del-row"
                onClick={() => act({ ...both((m) => deleteRow(m, ar)) }, [Math.max(0, Math.min(ar, rows.length - 2)), ac])}
                disabled={rows.length <= 1}
              >
                {t('editor.table.deleteRow')}
              </button>
              <button
                type="button"
                role="menuitem"
                className="docs-menu-item docs-menu-danger"
                data-testid="docs-table-del-col"
                onClick={() => act({ ...both((m) => deleteCol(m, ac)), col_widths: deleteColWidth(savedWidths, cols, ac) }, [ar, Math.max(0, Math.min(ac, cols - 2))])}
                disabled={cols <= 1}
              >
                {t('editor.table.deleteColumn')}
              </button>
              <div className="docs-menu-divider" role="separator" />
              <button
                type="button"
                role="menuitemcheckbox"
                aria-checked={header}
                className="docs-menu-item"
                data-testid="docs-table-header-row"
                onClick={() => onChange(index, { header_row: !header || undefined })}
              >
                <span className="docs-table-menu-check" aria-hidden="true">{header ? '✓' : ''}</span>
                {t('editor.table.headerRow')}
              </button>
              <button
                type="button"
                role="menuitemcheckbox"
                aria-checked={headerCol}
                className="docs-menu-item"
                data-testid="docs-table-header-col"
                onClick={() => onChange(index, { header_col: !headerCol || undefined })}
              >
                <span className="docs-table-menu-check" aria-hidden="true">{headerCol ? '✓' : ''}</span>
                {t('editor.table.headerColumn')}
              </button>
            </div>
          )}
        </div>
      )}
      {mention &&
        createPortal(
          <MentionPopover
            query={mention.query}
            style={mention.style}
            onSelect={onSelectMention}
            labels={{ create: (q) => t('mentions.createPage', { title: q }), empty: t('mentions.noPages') }}
            onClose={() => setMention(null)}
          />,
          document.body,
        )}
      {at &&
        mentionPageId &&
        createPortal(
          <UserMentionPopover
            query={at.query}
            pageId={mentionPageId}
            style={at.style}
            onSelect={onSelectPerson}
            dates={atDateLabels}
            onSelectDate={onSelectDate}
            onClose={() => setAt(null)}
          />,
          document.body,
        )}
      {fmt &&
        !link &&
        // Portal a body: un ancestro con transform rompería el position: fixed.
        createPortal(
          <div
            className="docs-format-toolbar docs-table-format"
            role="toolbar"
            aria-label={t('editor.table.format')}
            data-testid="docs-table-format"
            style={{ top: fmt.top, left: fmt.left }}
            // El clic en la barra no le saca la selección a la celda.
            onMouseDown={(e) => e.preventDefault()}
          >
            {MARKS.map((m) => {
              const on = isRangeFullyMarked(rows[fmt.r]?.[fmt.c] ?? '', m.tag, fmt.start, fmt.end);
              const hint = m.tag === 'strong' ? `${MOD_KEY}B` : m.tag === 'em' ? `${MOD_KEY}I` : m.tag === 'u' ? `${MOD_KEY}U` : m.tag === 's' ? `${MOD_KEY}${SHIFT_KEY}S` : `${MOD_KEY}E`;
              return (
                <button
                  key={m.tag}
                  type="button"
                  className={`docs-format-btn${m.tag === 'code' ? ' docs-format-btn-mono' : ''}${on ? ' active' : ''}`}
                  title={`${t(`editor.format.${m.key}`)} (${hint})`}
                  aria-label={t(`editor.format.${m.key}`)}
                  aria-pressed={on}
                  data-testid={`docs-table-format-${m.key}`}
                  onClick={() => applyMark(fmt.r, fmt.c, fmt.start, fmt.end, m.tag)}
                >
                  {m.tag === 'strong' ? <strong>B</strong> : m.tag === 'em' ? <em>I</em> : m.tag === 'u' ? <u>U</u> : m.tag === 's' ? <s>S</s> : '</>'}
                </button>
              );
            })}
            <span className="docs-format-menu-wrap">
              <button
                type="button"
                className="docs-format-btn"
                title={t('editor.format.color')}
                aria-label={t('editor.format.color')}
                aria-haspopup="menu"
                aria-expanded={colorOpen}
                data-testid="docs-table-format-color"
                onClick={() => setColorOpen((v) => !v)}
              >
                <span className="docs-format-color-a">A</span>
              </button>
              {colorOpen && (
                <span className="docs-format-menu docs-bmenu-colors" role="menu" aria-label={t('editor.format.color')} data-testid="docs-table-format-colors">
                  <span className="docs-command-title">{t('editor.colors.text')}</span>
                  {([null, ...DOCS_COLOR_NAMES] as Array<string | null>).map((c) => (
                    <button
                      key={c ?? 'default'}
                      type="button"
                      role="menuitem"
                      className="docs-bmenu-item"
                      data-testid={`docs-table-color-${c ?? 'default'}`}
                      onClick={() => {
                        setColorOpen(false);
                        applyCellColor(fmt.r, fmt.c, fmt.start, fmt.end, c);
                      }}
                    >
                      <span className="docs-color-swatch" data-color={c ?? 'default'} aria-hidden>
                        A
                      </span>
                      {t(`editor.colors.${c ?? 'default'}`)}
                    </button>
                  ))}
                  <span className="docs-command-title">{t('editor.colors.background')}</span>
                  {DOCS_COLOR_NAMES.map((c) => (
                    <button
                      key={`${c}_bg`}
                      type="button"
                      role="menuitem"
                      className="docs-bmenu-item"
                      data-testid={`docs-table-color-${c}_bg`}
                      onClick={() => {
                        setColorOpen(false);
                        applyCellColor(fmt.r, fmt.c, fmt.start, fmt.end, `${c}_bg`);
                      }}
                    >
                      <span className="docs-color-swatch" data-color={`${c}_bg`} aria-hidden>
                        A
                      </span>
                      {t(`editor.colors.bg_${c}`)}
                    </button>
                  ))}
                </span>
              )}
            </span>
            <span className="docs-format-sep" aria-hidden />
            <button
              type="button"
              className="docs-format-btn docs-format-btn-text"
              title={`${t('editor.format.link')} (${MOD_KEY}K)`}
              data-testid="docs-table-format-link"
              onClick={() => openLink({ ...fmt, top: fmt.top, left: Math.max(150, Math.min(window.innerWidth - 150, fmt.left)) })}
            >
              {t('editor.format.link')}
            </button>
          </div>,
          document.body,
        )}
      {link &&
        createPortal(
          <div ref={linkRef} className="docs-link-popover docs-table-link" role="dialog" aria-label={t('editor.format.link')} style={{ top: link.top, left: link.left }}>
            <input
              ref={linkInputRef}
              type="text"
              className="docs-link-input"
              defaultValue={link.href}
              placeholder={t('editor.format.linkPlaceholder')}
              aria-label={t('editor.format.link')}
              data-testid="docs-table-link-input"
              onKeyDown={(e) => {
                e.stopPropagation();
                if (e.key === 'Enter') {
                  e.preventDefault();
                  applyLink(e.currentTarget.value);
                } else if (e.key === 'Escape') {
                  e.preventDefault();
                  closeLink(true);
                }
              }}
            />
            <button type="button" className="docs-link-btn primary" onClick={() => applyLink(linkInputRef.current?.value ?? '')}>
              {t('editor.format.addLink')}
            </button>
            {link.href && (
              <button type="button" className="docs-link-btn" onClick={removeLink}>
                {t('editor.format.removeLink')}
              </button>
            )}
          </div>,
          document.body,
        )}
    </div>
  );
}
