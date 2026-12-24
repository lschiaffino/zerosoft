'use client';

import { useEffect, useRef, useState, type ClipboardEvent, type KeyboardEvent, type PointerEvent as ReactPointerEvent } from 'react';
import { useTranslations } from 'next-intl';
import type { DocsBlock } from '@/lib/docs-types';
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

const EMPTY: string[][] = [['', ''], ['', '']];
/** Paso del separador de columnas con las flechas del teclado (px). */
const KEY_STEP = 16;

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
 * salto dentro de la celda), Enter baja a la fila siguiente (y crea una al final), Tab y Shift+Tab van
 * de celda en celda y las flechas arriba y abajo cambian de fila. El borde derecho de cada columna se
 * arrastra para cambiarle el ancho (doble clic: vuelve al reparto automático). Pegar celdas de una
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
}: {
  block: DocsBlock;
  index: number;
  focused: boolean;
  readOnly?: boolean;
  onChange: (index: number, patch: Partial<DocsBlock>) => void;
  onKeyDown: (index: number, e: KeyboardEvent<HTMLElement>) => void;
  onFocus: (index: number) => void;
}) {
  const t = useTranslations('docs');
  const rootRef = useRef<HTMLDivElement | null>(null);
  const rows = block.rows?.length ? block.rows : EMPTY;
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
  const cellAt = (r: number, c: number) => rootRef.current?.querySelector<HTMLTextAreaElement>(`textarea[data-cell="${r}:${c}"]`) ?? null;
  // La celda destino de una fila recién agregada aparece en el próximo render: se enfoca después.
  const pendingFocus = useRef<[number, number] | null>(null);
  const measureCanvas = useRef<HTMLCanvasElement | null>(null);
  useEffect(() => {
    const p = pendingFocus.current;
    if (!p) return;
    const el = cellAt(p[0], p[1]);
    if (el) {
      pendingFocus.current = null;
      el.focus();
    }
  });
  const focusCell = (r: number, c: number) => {
    const el = cellAt(r, c);
    if (el) el.focus();
    else pendingFocus.current = [r, c];
  };

  // Recién creada (vacía y enfocada sin que el foco esté en una celda): a la primera celda.
  const fresh = rows.every((r) => r.every((c) => !c));
  useEffect(() => {
    if (readOnly || !focused || !fresh) return;
    if (rootRef.current?.contains(document.activeElement)) return;
    cellAt(0, 0)?.focus();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focused]);

  const addRow = (at = rows.length) => {
    if (rows.length >= MAX_ROWS) return;
    const next = copy();
    next.splice(at, 0, new Array(cols).fill(''));
    onChange(index, { rows: next });
  };
  const addCol = () => {
    if (cols >= MAX_COLS) return;
    onChange(index, { rows: copy().map((r) => [...r, '']), col_widths: insertColWidth(savedWidths, cols, cols) });
  };
  const apply = (patch: Partial<DocsBlock>, focus: [number, number]) => {
    onChange(index, patch);
    setActive(focus);
    focusCell(focus[0], focus[1]);
  };

  // Menú de opciones (insertar, borrar, encabezados): actúa sobre la celda activa.
  const [menuOpen, setMenuOpen] = useState(false);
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
  /** Mover: el menú queda abierto para seguir moviendo, y la celda activa acompaña a la fila o columna. */
  const move = (patch: Partial<DocsBlock>, to: [number, number]) => {
    onChange(index, patch);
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

  /**
   * ¿El texto de la celda entra en un solo renglón? Entonces arriba y abajo cambian de fila sin más.
   * Se mide el texto (el alto de la celda no sirve: se estira con la fila cuando otra celda es más alta).
   */
  const oneLine = (el: HTMLTextAreaElement) => {
    if (el.value.includes('\n')) return false;
    if (!el.value) return true;
    const cs = getComputedStyle(el);
    const ctx = (measureCanvas.current ??= document.createElement('canvas')).getContext('2d');
    if (!ctx) return el.value.length < 12;
    ctx.font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
    const room = el.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
    return ctx.measureText(el.value).width <= room - 1;
  };

  const onCellKey = (e: KeyboardEvent<HTMLTextAreaElement>, r: number, c: number) => {
    if (e.nativeEvent.isComposing) return;
    if (e.key === 'Enter' && !e.metaKey && !e.ctrlKey) {
      // Shift+Enter: salto de línea dentro de la celda (lo hace el navegador).
      if (e.shiftKey) return;
      // Enter se queda en la tabla: baja una fila (al final, crea una).
      e.preventDefault();
      if (r === rows.length - 1) addRow();
      focusCell(r + 1, c);
      return;
    }
    if (e.key === 'Tab') {
      e.preventDefault();
      if (e.shiftKey) {
        if (c > 0) focusCell(r, c - 1);
        else if (r > 0) focusCell(r - 1, cols - 1);
        return;
      }
      if (c < cols - 1) focusCell(r, c + 1);
      else {
        if (r === rows.length - 1) addRow();
        focusCell(r + 1, 0);
      }
      return;
    }
    if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && !e.shiftKey && !e.altKey && !e.metaKey && !e.ctrlKey) {
      const el = e.currentTarget;
      const up = e.key === 'ArrowUp';
      const atEdge = up ? el.selectionStart === 0 && el.selectionEnd === 0 : el.selectionStart === el.value.length;
      const inside = up ? r > 0 : r < rows.length - 1;
      if (oneLine(el) || atEdge) {
        if (inside) {
          e.preventDefault();
          focusCell(up ? r - 1 : r + 1, c);
          return;
        }
        // Primera o última fila: sale de la tabla (lo maneja el editor).
        onKeyDown(index, e);
        return;
      }
      // Celda de varios renglones: el cursor se mueve dentro. Si ya estaba en el primero (o el
      // último), el navegador lo deja donde está o lo lleva a la punta: recién ahí cambia de fila.
      const before = el.selectionStart;
      requestAnimationFrame(() => {
        if (document.activeElement !== el || el.selectionStart !== el.selectionEnd) return;
        const now = el.selectionStart;
        if (inside && (now === before || now === (up ? 0 : el.value.length))) focusCell(up ? r - 1 : r + 1, c);
      });
      return;
    }
    // Lo demás (Esc, Cmd+Enter para salir, flechas en los bordes) lo maneja el editor.
    onKeyDown(index, e);
  };

  const onCellPaste = (e: ClipboardEvent<HTMLTextAreaElement>, r: number, c: number) => {
    if (readOnly) return;
    const grid = parseGrid(e.clipboardData.getData('text/plain')) ?? htmlTableToGrid(e.clipboardData.getData('text/html'));
    // Texto común (o una sola celda): se pega dentro de la celda, como siempre.
    if (!grid || (grid.length === 1 && grid[0].length === 1)) return;
    e.preventDefault();
    const next = pasteGrid(rows, r, c, grid);
    const nextCols = next[0]?.length ?? cols;
    let nextWidths = savedWidths;
    for (let k = cols; nextWidths && k < nextCols; k++) nextWidths = insertColWidth(nextWidths, k, k);
    onChange(index, { rows: next, ...(nextWidths ? { col_widths: nextWidths } : {}) });
  };

  // ---- Ancho de columnas ----
  /** Ancho en pantalla de cada columna (para fijarlos todos al primer arrastre). */
  const measure = (): number[] => {
    const first = rootRef.current?.querySelector('tr');
    const cells = first ? [...first.children] : [];
    return Array.from({ length: cols }, (_, c) => clampColWidth((cells[c] as HTMLElement | undefined)?.offsetWidth ?? TABLE_DEFAULT_COL_WIDTH));
  };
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

  const total = widths ? widths.reduce((sum, _, c) => sum + widthOf(c), 0) : 0;

  return (
    <div className={`docs-table-wrap${header ? ' has-header' : ''}${widths ? ' has-widths' : ''}`} data-index={index} ref={rootRef}>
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
                  const isColHead = header && r === 0;
                  const isRowHead = headerCol && c === 0 && !isColHead;
                  const Cell = isColHead || isRowHead ? 'th' : 'td';
                  const value = row[c] ?? '';
                  return (
                    <Cell
                      key={c}
                      scope={isColHead ? 'col' : isRowHead ? 'row' : undefined}
                      // Un clic en el aire de una celda más baja que su fila también entra a escribir.
                      onMouseDown={(e) => {
                        if (e.target !== e.currentTarget) return;
                        e.preventDefault();
                        cellAt(r, c)?.focus();
                      }}
                    >
                      {/* El contenedor copia el texto (data-value) para medir el alto: la celda crece con lo escrito. */}
                      <div className="docs-table-cellwrap" data-value={`${value}​`}>
                        <textarea
                          className="docs-table-cell"
                          data-cell={`${r}:${c}`}
                          aria-label={t('editor.table.cell', { row: r + 1, col: c + 1 })}
                          rows={1}
                          value={value}
                          readOnly={readOnly}
                          onChange={(e) => {
                            const next = copy();
                            next[r][c] = e.target.value;
                            onChange(index, { rows: next });
                          }}
                          onKeyDown={(e) => onCellKey(e, r, c)}
                          onPaste={(e) => onCellPaste(e, r, c)}
                          onFocus={() => {
                            setActive([r, c]);
                            onFocus(index);
                          }}
                        />
                      </div>
                      {!readOnly && (
                        <span
                          className={`docs-table-resize${dragCol === c ? ' dragging' : ''}`}
                          data-testid={r === 0 ? `docs-table-resize-${c}` : undefined}
                          // Solo el de la primera fila entra en el orden del teclado (uno por columna).
                          {...(r === 0
                            ? {
                                role: 'separator',
                                tabIndex: 0,
                                'aria-orientation': 'vertical' as const,
                                'aria-label': t('editor.table.resizeColumn', { col: c + 1 }),
                                'aria-valuenow': widths ? widthOf(c) : undefined,
                                title: t('editor.table.resizeHint'),
                                onKeyDown: (e: KeyboardEvent<HTMLSpanElement>) => onResizeKey(e, c),
                              }
                            : { 'aria-hidden': true })}
                          onPointerDown={(e) => onResizeDown(e, c)}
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
              <p className="docs-table-menu-where">{t('editor.table.cell', { row: ar + 1, col: ac + 1 })}</p>
              <button type="button" role="menuitem" className="docs-menu-item" data-testid="docs-table-row-above" onClick={() => act({ rows: insertRow(rows, ar) }, [ar, ac])} disabled={rows.length >= MAX_ROWS}>
                {t('editor.table.rowAbove')}
              </button>
              <button type="button" role="menuitem" className="docs-menu-item" data-testid="docs-table-row-below" onClick={() => act({ rows: insertRow(rows, ar + 1) }, [ar + 1, ac])} disabled={rows.length >= MAX_ROWS}>
                {t('editor.table.rowBelow')}
              </button>
              <button
                type="button"
                role="menuitem"
                className="docs-menu-item"
                data-testid="docs-table-col-left"
                onClick={() => act({ rows: insertCol(rows, ac), col_widths: insertColWidth(savedWidths, cols, ac) }, [ar, ac])}
                disabled={cols >= MAX_COLS}
              >
                {t('editor.table.colLeft')}
              </button>
              <button
                type="button"
                role="menuitem"
                className="docs-menu-item"
                data-testid="docs-table-col-right"
                onClick={() => act({ rows: insertCol(rows, ac + 1), col_widths: insertColWidth(savedWidths, cols, ac + 1) }, [ar, ac + 1])}
                disabled={cols >= MAX_COLS}
              >
                {t('editor.table.colRight')}
              </button>
              <div className="docs-menu-divider" role="separator" />
              <button type="button" role="menuitem" className="docs-menu-item" data-testid="docs-table-move-row-up" data-move="" onClick={() => move({ rows: moveRow(rows, ar, ar - 1) }, [ar - 1, ac])} disabled={ar <= 0}>
                {t('editor.table.moveRowUp')}
              </button>
              <button type="button" role="menuitem" className="docs-menu-item" data-testid="docs-table-move-row-down" data-move="" onClick={() => move({ rows: moveRow(rows, ar, ar + 1) }, [ar + 1, ac])} disabled={ar >= rows.length - 1}>
                {t('editor.table.moveRowDown')}
              </button>
              <button type="button" role="menuitem" className="docs-menu-item" data-testid="docs-table-move-col-left" data-move="" onClick={() => move({ rows: moveCol(rows, ac, ac - 1), col_widths: moveColWidth(savedWidths, cols, ac, ac - 1) }, [ar, ac - 1])} disabled={ac <= 0}>
                {t('editor.table.moveColLeft')}
              </button>
              <button type="button" role="menuitem" className="docs-menu-item" data-testid="docs-table-move-col-right" data-move="" onClick={() => move({ rows: moveCol(rows, ac, ac + 1), col_widths: moveColWidth(savedWidths, cols, ac, ac + 1) }, [ar, ac + 1])} disabled={ac >= cols - 1}>
                {t('editor.table.moveColRight')}
              </button>
              <div className="docs-menu-divider" role="separator" />
              <button type="button" role="menuitem" className="docs-menu-item" data-testid="docs-table-dup-row" onClick={() => act({ rows: duplicateRow(rows, ar) }, [ar + 1, ac])} disabled={rows.length >= MAX_ROWS}>
                {t('editor.table.duplicateRow')}
              </button>
              <button type="button" role="menuitem" className="docs-menu-item" data-testid="docs-table-dup-col" onClick={() => act({ rows: duplicateCol(rows, ac), col_widths: duplicateColWidth(savedWidths, cols, ac) }, [ar, ac + 1])} disabled={cols >= MAX_COLS}>
                {t('editor.table.duplicateColumn')}
              </button>
              <div className="docs-menu-divider" role="separator" />
              <button
                type="button"
                role="menuitem"
                className="docs-menu-item docs-menu-danger"
                data-testid="docs-table-del-row"
                onClick={() => act({ rows: deleteRow(rows, ar) }, [Math.max(0, Math.min(ar, rows.length - 2)), ac])}
                disabled={rows.length <= 1}
              >
                {t('editor.table.deleteRow')}
              </button>
              <button
                type="button"
                role="menuitem"
                className="docs-menu-item docs-menu-danger"
                data-testid="docs-table-del-col"
                onClick={() => act({ rows: deleteCol(rows, ac), col_widths: deleteColWidth(savedWidths, cols, ac) }, [ar, Math.max(0, Math.min(ac, cols - 2))])}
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
    </div>
  );
}
