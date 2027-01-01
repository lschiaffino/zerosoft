'use client';

import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { LONG_PRESS_MS, dragRange, pressMoved } from '@/lib/crew/diff-drag';
import { LIMITS, clip, noteKey, parsePatch, rangeCode, type DiffFile, type DiffLine, type DiffNote } from '@/lib/crew/types';
import { fileSig, parseViewed, setViewed, viewedState, type ViewedMap } from '@/lib/crew/diff-viewed';
import { CONTEXT_STEP, diffGaps, expandGap, hiddenCount, openLines, type ContextSource, type DiffGap, type GapOpen } from '@/lib/crew/diff-context';

/** Las líneas ocultas de un archivo: el archivo leído (si ya se pidió), si se está leyendo o falló, y lo abierto. */
type FileContext = { src: ContextSource | null; loading: boolean; error: boolean; open: Record<number, GapOpen> };
import { noteDirty } from '@/lib/crew/note-draft';

type CodeLine = DiffLine & { kind: 'add' | 'del' | 'ctx' };

/** La línea de una nota: las agregadas y de contexto con la numeración nueva, las borradas con la vieja. */
function lineNo(l: CodeLine): number {
  return (l.kind === 'del' ? l.oldNo : l.newNo) ?? 0;
}

/** Las filas de código de un archivo: su clave de nota y el bloque (hunk) al que pertenecen, para armar rangos. */
function fileRows(f: DiffFile) {
  let hunk = 0;
  const keys: Array<string | null> = [];
  const hunks: number[] = [];
  const index = new Map<string, number>();
  f.lines.forEach((l, i) => {
    if (l.kind === 'hunk') {
      hunk++;
      keys.push(null);
      hunks.push(hunk);
      return;
    }
    const no = lineNo(l as CodeLine);
    const key = no > 0 ? noteKey({ path: f.path, kind: l.kind as CodeLine['kind'], line: no }) : null;
    keys.push(key);
    hunks.push(hunk);
    if (key) index.set(key, i);
  });
  return { keys, hunks, index };
}

/** La fila de código de la tabla de `el` a la altura `y`: la última que empieza arriba de `y`, o la primera. */
function rowAtY(el: HTMLElement, y: number): number | null {
  const rows = el.closest('tbody')?.querySelectorAll<HTMLElement>('tr[data-row]');
  if (!rows?.length) return null;
  let hit = rows[0];
  for (const r of rows) {
    if (r.getBoundingClientRect().top > y) break;
    hit = r;
  }
  return Number(hit.dataset.row);
}

/** Un arrastre del + en curso: la fila donde empezó, las filas que abarca hasta ahora y el botón que lo empezó. */
type Drag = { path: string; pivot: number; start: number; end: number; el: HTMLElement; touch?: boolean };

/** Un dedo apoyado sobre el + que todavía no llegó a la pulsación larga: dónde apoyó y el temporizador. */
type Press = { x: number; y: number; timer: number };

/** Mientras se elige un rango con el dedo, la página no hace scroll. */
const holdScroll = (e: TouchEvent) => {
  if (e.cancelable) e.preventDefault();
};

/** Lo que se está escribiendo: el archivo, las filas elegidas (de `start` a `end`, inclusive) y la nota que se edita. */
type Editing = { path: string; start: number; end: number; pivot: number; original: string | null };

/**
 * El diff de una tarea, archivo por archivo, con números de línea viejos y nuevos. Cada archivo se pliega
 * (<details>, abierto por defecto). Las líneas largas hacen scroll dentro de su archivo, nunca en la página.
 *
 * Con `onNotes` (la dueña, con la tarea terminada) cada línea tiene un botón para dejarle una nota al agente, como en
 * la revisión de Orca: la nota queda debajo de la línea y sale con el próximo seguimiento. Una nota puede abarcar
 * varias líneas seguidas del mismo bloque, como en GitHub: Shift + clic en el + de otra línea, o los botones del
 * formulario para sumar la línea de arriba o la de abajo (sin teclado, en el teléfono). Con el mouse o un lápiz, además,
 * se arrastra el + de una línea hasta otra y al soltar se abre la nota con ese rango. En una pantalla táctil el arrastre
 * queda para el scroll. Sin `onNotes`, solo lectura.
 *
 * Con `viewedKey`, cada archivo tiene "Visto" (lib/crew/diff-viewed): lo pliega y queda guardado en este navegador. Si
 * un seguimiento lo vuelve a cambiar, vuelve abierto y sin marcar, con "Cambió desde que lo viste".
 *
 * Con `only`, muestra solo esos archivos ("Última ronda", lib/crew/last-round); "Visto" cuenta sobre los que muestra.
 *
 * Con `loadFile`, entre bloques (y antes del primero y después del último) hay botones para ver las líneas sin cambios
 * que el diff no trae, de a 20 como en GitHub (lib/crew/diff-context). El archivo se pide una vez, al primer clic. Esas
 * líneas son solo para leer: no llevan +, ni entran en rangos ni arrastres (no tienen data-row).
 */
export default function DiffView({
  patch,
  truncated,
  notes = [],
  onNotes,
  viewedKey,
  only,
  loadFile,
}: {
  patch: string;
  truncated: boolean;
  notes?: DiffNote[];
  onNotes?: (next: DiffNote[]) => void;
  viewedKey?: string;
  only?: readonly string[];
  loadFile?: (f: { path: string; oldPath: string }) => Promise<ContextSource>;
}) {
  const t = useTranslations('crew.diff');
  const tn = useTranslations('crew.notes');
  const tm = useTranslations('crew.diff.more');
  const files = useMemo(() => {
    const all = parsePatch(patch);
    // Con el diff cortado, el último archivo puede quedar a medias: sus huecos no serían los de verdad.
    return all.map((f, i) => ({ ...f, rows: fileRows(f), sig: fileSig(f), gaps: truncated && i === all.length - 1 ? [] : diffGaps(f) }));
  }, [patch, truncated]);
  // Por archivo y firma: si un seguimiento cambia el diff, se vuelve a pedir.
  const [context, setContext] = useState<Record<string, FileContext>>({});
  const byKey = useMemo(() => new Map(notes.map((n) => [noteKey(n), n])), [notes]);
  const [editing, setEditing] = useState<Editing | null>(null);
  const [draft, setDraft] = useState('');
  /** Aviso en la nota abierta con algo sin guardar: tras un Esc ('esc') o tras el + de otra línea ('busy'). */
  const [warn, setWarn] = useState<'esc' | 'busy' | null>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const returnTo = useRef<HTMLElement | null>(null);
  const editingOpen = !!editing;
  const [viewed, setViewedMap] = useState<ViewedMap>({});
  // Lo que se abrió o plegó a mano, por ruta y firma: si el archivo cambia, vuelve a lo que diga "Visto".
  const [folded, setFolded] = useState<Record<string, boolean>>({});
  const dragRef = useRef<Drag | null>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  /** El clic que llega justo después de soltar un arrastre no abre otra nota. */
  const skipClick = useRef(false);
  const pressRef = useRef<Press | null>(null);
  const cancelPress = () => {
    if (pressRef.current) window.clearTimeout(pressRef.current.timer);
    pressRef.current = null;
  };
  // Al desmontar en medio de un gesto: sin temporizadores sueltos ni la página trabada sin scroll.
  useEffect(
    () => () => {
      if (pressRef.current) window.clearTimeout(pressRef.current.timer);
      document.removeEventListener('touchmove', holdScroll);
    },
    [],
  );

  useEffect(() => {
    if (editingOpen) inputRef.current?.focus();
  }, [editingOpen]);

  useEffect(() => {
    if (!viewedKey) return;
    try {
      setViewedMap(parseViewed(window.localStorage.getItem(viewedKey)));
    } catch {
      setViewedMap({});
    }
  }, [viewedKey]);

  if (!files.length) return null;
  const foldKey = (f: (typeof files)[number]) => `${f.path}\n${f.sig}`;
  const stateOf = (f: (typeof files)[number]) => (viewedKey ? viewedState(viewed, f.path, f.sig) : 'unviewed');
  const isOpen = (f: (typeof files)[number]) => folded[foldKey(f)] ?? stateOf(f) !== 'viewed';
  const markViewed = (f: (typeof files)[number], on: boolean) => {
    if (!viewedKey) return;
    const next = setViewed(viewed, files, f.path, f.sig, on);
    setViewedMap(next);
    setFolded((m) => ({ ...m, [foldKey(f)]: !on }));
    try {
      if (Object.keys(next).length) window.localStorage.setItem(viewedKey, JSON.stringify(next));
      else window.localStorage.removeItem(viewedKey);
    } catch {
      // Sin almacenamiento (ventana privada): vale mientras la página está abierta.
    }
  };
  const shown = only ? files.filter((f) => only.includes(f.path)) : files;
  const seen = viewedKey ? shown.filter((f) => stateOf(f) === 'viewed').length : 0;
  const editable = !!onNotes;
  const fileOf = (path: string) => files.find((f) => f.path === path);

  /** Las filas que abarca una nota guardada (la primera y la última), si siguen en el diff. */
  const span = (f: (typeof files)[number], n: DiffNote): [number, number] | null => {
    const end = f.rows.index.get(noteKey(n));
    if (end === undefined) return null;
    const from = n.from ? f.rows.index.get(noteKey({ path: n.path, ...n.from })) : end;
    return from === undefined || from > end ? [end, end] : [from, end];
  };

  const openAt = (f: (typeof files)[number], row: number, from: HTMLElement, shift: boolean) => {
    // Shift + clic con una nota abierta en el mismo bloque: el rango va de la primera línea tocada a esta.
    if (shift && editing && editing.path === f.path && f.rows.hunks[editing.pivot] === f.rows.hunks[row]) {
      const lo = Math.min(editing.pivot, row);
      const hi = Math.max(editing.pivot, row);
      if (hi - lo < LIMITS.noteRange) {
        setEditing({ ...editing, start: lo, end: hi });
        requestAnimationFrame(() => inputRef.current?.focus());
        return;
      }
    }
    if (holdDirty(f.path, row, row)) return;
    returnTo.current = from;
    const key = f.rows.keys[row];
    const note = key ? byKey.get(key) : undefined;
    const sp = note ? span(f, note) : null;
    setEditing({ path: f.path, start: sp?.[0] ?? row, end: row, pivot: sp?.[0] ?? row, original: note && key ? key : null });
    setDraft(note?.text ?? '');
    setWarn(null);
    requestAnimationFrame(() => inputRef.current?.focus());
  };
  /** ¿La nota abierta tiene algo sin guardar? */
  const dirty = () => !!editing && noteDirty(draft, editing.original ? byKey.get(editing.original)?.text : null);
  /**
   * Con algo sin guardar en la nota abierta, otra línea no la reemplaza: queda abierta, con el foco y el aviso. Tocar de
   * nuevo el + de la misma nota (su última fila) solo devuelve el foco. Devuelve true si no hay que abrir la otra.
   */
  const holdDirty = (path: string, lo: number, hi: number) => {
    if (!editing || !dirty()) return false;
    const same = editing.path === path && (lo === hi ? editing.end === hi : editing.start === lo && editing.end === hi);
    setWarn(same ? null : 'busy');
    requestAnimationFrame(() => inputRef.current?.focus());
    return true;
  };
  /** Abre el formulario sobre las filas `lo` a `hi` (tras un arrastre). Si la última ya tiene nota, se edita esa. */
  const openRange = (f: (typeof files)[number], lo: number, hi: number, pivot: number, from: HTMLElement) => {
    if (holdDirty(f.path, lo, hi)) return;
    returnTo.current = from;
    const key = f.rows.keys[hi];
    const note = key ? byKey.get(key) : undefined;
    setEditing({ path: f.path, start: lo, end: hi, pivot, original: note && key ? key : null });
    setDraft(note?.text ?? '');
    setWarn(null);
    requestAnimationFrame(() => inputRef.current?.focus());
  };
  const endDrag = () => {
    cancelPress();
    if (dragRef.current?.touch) document.removeEventListener('touchmove', holdScroll);
    dragRef.current = null;
    setDrag(null);
  };
  /** El dedo quedó quieto sobre el + de la fila `row`: empieza a elegir un rango y la página deja de hacer scroll. */
  const startTouchDrag = (path: string, row: number, el: HTMLElement) => {
    pressRef.current = null;
    if (!el.isConnected) return;
    document.addEventListener('touchmove', holdScroll, { passive: false });
    dragRef.current = { path, pivot: row, start: row, end: row, el, touch: true };
    setDrag(dragRef.current);
    navigator.vibrate?.(10);
  };
  const close = () => {
    setEditing(null);
    setDraft('');
    setWarn(null);
    // El foco vuelve a donde estaba (el botón de la línea o Editar), para seguir con el teclado.
    const el = returnTo.current;
    requestAnimationFrame(() => (el?.isConnected ? el.focus() : null));
  };
  /** ¿Se puede sumar la fila `row` al rango? Tiene que ser código del mismo bloque y no pasarse del tope. */
  const canGrow = (f: (typeof files)[number], e: Editing, row: number) =>
    row >= 0 && row < f.lines.length && !!f.rows.keys[row] && f.rows.hunks[row] === f.rows.hunks[e.end] && e.end - e.start + 1 < LIMITS.noteRange;
  const grow = (dir: -1 | 1) => {
    const f = editing && fileOf(editing.path);
    if (!editing || !f) return;
    const row = dir < 0 ? editing.start - 1 : editing.end + 1;
    if (!canGrow(f, editing, row)) return;
    setEditing(dir < 0 ? { ...editing, start: row } : { ...editing, end: row });
    requestAnimationFrame(() => inputRef.current?.focus());
  };
  const single = () => {
    if (!editing) return;
    setEditing({ ...editing, start: editing.end, pivot: editing.end });
    requestAnimationFrame(() => inputRef.current?.focus());
  };
  const save = () => {
    const f = editing && fileOf(editing.path);
    if (!editing || !f || !onNotes) return;
    const text = draft.trim();
    const last = f.lines[editing.end] as CodeLine;
    const first = f.lines[editing.start] as CodeLine;
    const key = f.rows.keys[editing.end]!;
    const rest = notes.filter((n) => noteKey(n) !== editing.original && noteKey(n) !== key);
    const ranged = editing.start < editing.end;
    const note: DiffNote = {
      path: f.path,
      kind: last.kind,
      line: lineNo(last),
      code: ranged ? rangeCode(f.lines.slice(editing.start, editing.end + 1) as CodeLine[]) : clip(last.text, LIMITS.noteCode),
      text: clip(text, LIMITS.note),
      ...(ranged ? { from: { kind: first.kind, line: lineNo(first) } } : {}),
    };
    onNotes(text ? [...rest, note] : rest);
    close();
  };
  const remove = (key: string) => onNotes?.(notes.filter((n) => noteKey(n) !== key));
  const cols = editable ? 4 : 3;
  /** "Líneas 3 a 7", con los números que se ven en el diff. */
  const rangeLabel = (f: (typeof files)[number], a: number, b: number) =>
    tn('range', { from: lineNo(f.lines[a] as CodeLine), to: lineNo(f.lines[b] as CodeLine) });

  const ctxKey = foldKey;
  const EMPTY: GapOpen = { top: 0, bottom: 0 };
  /** Abre líneas de un hueco; la primera vez pide el archivo. */
  const expand = async (f: (typeof files)[number], g: DiffGap, dir: 'up' | 'down' | 'all') => {
    if (!loadFile) return;
    const k = ctxKey(f);
    const cur = context[k];
    if (cur?.loading) return;
    if (cur?.src) {
      const src = cur.src;
      setContext((m) => ({ ...m, [k]: { ...cur, open: { ...cur.open, [g.index]: expandGap(g, cur.open[g.index] ?? EMPTY, dir, src) } } }));
      return;
    }
    setContext((m) => ({ ...m, [k]: { src: null, loading: true, error: false, open: cur?.open ?? {} } }));
    try {
      const src = await loadFile({ path: f.path, oldPath: f.oldPath || f.path });
      setContext((m) => {
        const open = m[k]?.open ?? {};
        return { ...m, [k]: { src, loading: false, error: false, open: { ...open, [g.index]: expandGap(g, open[g.index] ?? EMPTY, dir, src) } } };
      });
    } catch {
      setContext((m) => ({ ...m, [k]: { src: null, loading: false, error: true, open: m[k]?.open ?? {} } }));
    }
  };
  /** Un hueco: las líneas abiertas arriba, la fila con los botones (si queda algo oculto) y las abiertas abajo. */
  const gapRows = (f: (typeof files)[number], g: DiffGap, hunkText: string | null) => {
    const fc = context[ctxKey(f)];
    const src = fc?.src ?? null;
    const open = fc?.open[g.index] ?? EMPTY;
    const { top, bottom } = openLines(g, open, src);
    const left = hiddenCount(g, open, src);
    const first = g.index === 0;
    const last = g.oldTo === null;
    const ctxRow = (l: DiffLine, at: string) => (
      <tr key={at} className="cw-dl is-ctx is-more" data-testid="crew-diff-more-line">
        {editable && <td className="cw-note-gutter" />}
        <td className="cw-ln num" aria-hidden="true">
          {l.oldNo}
        </td>
        <td className="cw-ln num" aria-hidden="true">
          {l.newNo}
        </td>
        <td className="cw-code">
          <span aria-hidden="true"> </span>
          {l.text}
        </td>
      </tr>
    );
    const btn = (dir: 'up' | 'down' | 'all', label: string) => (
      <button
        type="button"
        className="btn btn-ghost btn-sm cw-diff-more-btn"
        disabled={fc?.loading}
        onClick={(e) => {
          // Si el botón se va (el hueco quedó abierto entero), el foco pasa al código del archivo y no al principio.
          const el = e.currentTarget;
          const region = el.closest<HTMLElement>('.cw-diff-scroll');
          void expand(f, g, dir).then(() => requestAnimationFrame(() => !el.isConnected && region?.focus({ preventScroll: true })));
        }}
        data-testid={`crew-diff-more-${dir}`}
      >
        {dir === 'up' ? <span aria-hidden="true">↑ </span> : dir === 'down' ? <span aria-hidden="true">↓ </span> : null}
        {label}
      </button>
    );
    // Un hueco ya abierto entero (o el del final, si el archivo no sigue): sin fila de botones ni cabecera.
    return (
      <Fragment key={`gap-${g.index}`}>
        {top.map((l) => ctxRow(l, `gt-${g.index}-${l.oldNo}`))}
        {left !== 0 && (
          <tr className="cw-dl is-hunk cw-diff-more" data-testid="crew-diff-more">
            <td colSpan={cols}>
              <div className="cw-diff-more-bar">
                {left === null
                  ? btn('down', tm('rest'))
                  : left <= CONTEXT_STEP
                    ? btn('all', tm('all', { n: left }))
                    : (
                        <>
                          {!first && btn('down', tm('down', { n: CONTEXT_STEP }))}
                          {!last && btn('up', tm('up', { n: CONTEXT_STEP }))}
                        </>
                      )}
                {hunkText && <span className="cw-diff-more-hunk">{hunkText}</span>}
                <span className="ui-help" role="status">
                  {fc?.loading ? tm('loading') : fc?.error ? tm('error') : ''}
                </span>
              </div>
            </td>
          </tr>
        )}
        {bottom.map((l) => ctxRow(l, `gb-${g.index}-${l.oldNo}`))}
      </Fragment>
    );
  };

  return (
    <div className="cw-diff" data-testid="crew-diff">
      {truncated && <p className="ui-help">{t('truncated')}</p>}
      {viewedKey && (
        <p className="ui-help cw-diff-seen num" role="status" data-testid="crew-diff-seen" data-seen={seen}>
          {t('seen', { n: seen, total: shown.length })}
        </p>
      )}
      {shown.map((f) => {
        const state = stateOf(f);
        return (
        <details
          key={`${f.oldPath}>${f.path}`}
          className="cw-diff-file"
          open={isOpen(f)}
          onToggle={(e) => {
            const open = e.currentTarget.open;
            if (open !== isOpen(f)) setFolded((m) => ({ ...m, [foldKey(f)]: open }));
          }}
          data-testid="crew-diff-file"
          data-viewed={viewedKey ? state : undefined}
        >
          <summary className="cw-diff-head">
            <span className="cw-diff-path cw-mono">{f.status === 'renamed' ? `${f.oldPath} → ${f.path}` : f.path}</span>
            <span className="cw-diff-kind">{t(`kind.${f.status}`)}</span>
            {state === 'changed' && (
              <span className="cw-diff-changed" data-testid="crew-diff-changed">
                {t('changedSince')}
              </span>
            )}
            <span className="cw-stat num">
              <span className="cw-add">+{f.additions}</span> <span className="cw-del">−{f.deletions}</span>
            </span>
            {viewedKey && (
              <label className="ui-check cw-diff-viewed">
                <input
                  type="checkbox"
                  checked={state === 'viewed'}
                  onChange={(e) => markViewed(f, e.target.checked)}
                  aria-label={t('viewedFile', { path: f.path })}
                  data-testid="crew-diff-viewed"
                />
                <span>{t('viewed')}</span>
              </label>
            )}
          </summary>
          {f.binary ? (
            <p className="cw-diff-note">{t('binary')}</p>
          ) : (
            <div className="cw-diff-scroll" tabIndex={0} role="region" aria-label={f.path}>
              <table className={`cw-diff-table${editable ? ' has-notes' : ''}${drag?.path === f.path ? ' is-dragging' : ''}`}>
                <tbody>
                  {(() => {
                    // Filas que cubre alguna nota guardada con rango, y las elegidas en el formulario abierto.
                    const covered = new Set<number>();
                    for (const n of notes) {
                      if (n.path !== f.path || !n.from) continue;
                      const sp = span(f, n);
                      if (sp) for (let r = sp[0]; r <= sp[1]; r++) covered.add(r);
                    }
                    const sel = editing && editing.path === f.path ? editing : null;
                    const dragSel = drag && drag.path === f.path ? drag : null;
                    const gapAt = new Map(loadFile ? f.gaps.map((g) => [g.index, g]) : []);
                    const tail = loadFile ? f.gaps.find((g) => g.oldTo === null) : undefined;
                    const rows = f.lines.map((l, i) => {
                    if (l.kind === 'hunk') {
                      const g = gapAt.get(f.rows.hunks[i] - 1);
                      if (g) return gapRows(f, g, l.text);
                      return (
                        <tr key={i} className="cw-dl is-hunk">
                          <td colSpan={cols}>{l.text}</td>
                        </tr>
                      );
                    }
                    const line = l as CodeLine;
                    const no = lineNo(line);
                    const key = f.rows.keys[i] ?? '';
                    const note = byKey.get(key);
                    const isEditing = !!sel && sel.end === i;
                    const inSel = (!!sel && i >= sel.start && i <= sel.end) || (!!dragSel && i >= dragSel.start && i <= dragSel.end);
                    const noteSpan = note ? span(f, note) : null;
                    return (
                      <Fragment key={i}>
                        <tr
                          className={`cw-dl is-${line.kind}${note ? ' has-note' : ''}${covered.has(i) && !note ? ' in-range' : ''}${inSel ? ' is-sel' : ''}`}
                          data-sel={inSel ? 'true' : undefined}
                          data-row={i}
                        >
                          {editable && (
                            <td className="cw-note-gutter">
                              {no > 0 && (
                                <button
                                  type="button"
                                  className="cw-note-add"
                                  aria-label={tn('add', { line: no })}
                                  title={tn('add', { line: no })}
                                  aria-expanded={isEditing}
                                  onClick={(e) => {
                                    if (skipClick.current) {
                                      skipClick.current = false;
                                      return;
                                    }
                                    openAt(f, i, e.currentTarget, e.shiftKey);
                                  }}
                                  onPointerDown={(e) => {
                                    skipClick.current = false;
                                    cancelPress();
                                    if (e.button !== 0 || e.shiftKey) return;
                                    // Con el dedo, deslizar es hacer scroll: el rango se elige dejándolo quieto un momento.
                                    if (e.pointerType === 'touch') {
                                      const el = e.currentTarget;
                                      const timer = window.setTimeout(() => startTouchDrag(f.path, i, el), LONG_PRESS_MS);
                                      pressRef.current = { x: e.clientX, y: e.clientY, timer };
                                      return;
                                    }
                                    e.preventDefault(); // sin selección de texto mientras se arrastra
                                    e.currentTarget.setPointerCapture?.(e.pointerId);
                                    dragRef.current = { path: f.path, pivot: i, start: i, end: i, el: e.currentTarget };
                                  }}
                                  onPointerMove={(e) => {
                                    const p = pressRef.current;
                                    if (p && pressMoved(p, { x: e.clientX, y: e.clientY })) cancelPress();
                                    const d = dragRef.current;
                                    if (!d) return;
                                    // La fila a la altura del puntero (por su posición vertical: entre medio puede haber una
                                    // nota, y fuera de la tabla vale la primera o la última).
                                    const target = rowAtY(d.el, e.clientY);
                                    if (target === null) return;
                                    const [lo, hi] = dragRange(f.rows, d.pivot, target, LIMITS.noteRange);
                                    if (lo === d.start && hi === d.end) return;
                                    dragRef.current = { ...d, start: lo, end: hi };
                                    setDrag(dragRef.current);
                                  }}
                                  onPointerUp={() => {
                                    const d = dragRef.current;
                                    endDrag();
                                    // Sin moverse: es un clic común (con el dedo, una pulsación larga quieta abre esa línea).
                                    if (!d || (d.start === d.end && !d.touch)) return;
                                    // El clic que pueda llegar de este mismo gesto no abre otra nota; si no llega, se olvida.
                                    skipClick.current = true;
                                    window.setTimeout(() => (skipClick.current = false), 400);
                                    if (d.start === d.end) openAt(f, d.start, d.el, false);
                                    else openRange(f, d.start, d.end, d.pivot, d.el);
                                  }}
                                  onPointerCancel={endDrag}
                                  // La pulsación larga no abre el menú del sistema sobre el +.
                                  onContextMenu={(e) => e.preventDefault()}
                                  onLostPointerCapture={() => dragRef.current && endDrag()}
                                  data-testid="crew-note-add"
                                >
                                  <span aria-hidden="true">+</span>
                                </button>
                              )}
                            </td>
                          )}
                          <td className="cw-ln num" aria-hidden="true">
                            {line.oldNo ?? ''}
                          </td>
                          <td className="cw-ln num" aria-hidden="true">
                            {line.newNo ?? ''}
                          </td>
                          <td className="cw-code">
                            <span className="sr-only">{line.kind === 'add' ? t('added') : line.kind === 'del' ? t('removed') : ''}</span>
                            <span aria-hidden="true">{line.kind === 'add' ? '+' : line.kind === 'del' ? '−' : ' '}</span>
                            {line.text}
                          </td>
                        </tr>
                        {isEditing ? (
                          <tr className="cw-note-row">
                            <td colSpan={cols}>
                              <form
                                className="cw-note"
                                data-testid="crew-note-form"
                                onSubmit={(e) => {
                                  e.preventDefault();
                                  save();
                                }}
                              >
                                <div className="cw-note-range" data-testid="crew-note-range">
                                  <span className="cw-note-lines" data-testid="crew-note-lines" data-from={lineNo(f.lines[sel!.start] as CodeLine)} data-to={no}>
                                    {sel!.start < sel!.end ? rangeLabel(f, sel!.start, sel!.end) : tn('line', { line: no })}
                                  </span>
                                  <button
                                    type="button"
                                    className="btn btn-sm"
                                    onClick={() => grow(-1)}
                                    disabled={!canGrow(f, sel!, sel!.start - 1)}
                                    data-testid="crew-note-grow-up"
                                  >
                                    {tn('growUp')}
                                  </button>
                                  <button
                                    type="button"
                                    className="btn btn-sm"
                                    onClick={() => grow(1)}
                                    disabled={!canGrow(f, sel!, sel!.end + 1)}
                                    data-testid="crew-note-grow-down"
                                  >
                                    {tn('growDown')}
                                  </button>
                                  {sel!.start < sel!.end && (
                                    <button type="button" className="btn btn-sm" onClick={single} data-testid="crew-note-single">
                                      {tn('single')}
                                    </button>
                                  )}
                                </div>
                                <label className="ui-field">
                                  <span className="label">{tn('label')}</span>
                                  <textarea
                                    ref={inputRef}
                                    className="input cw-note-input"
                                    rows={3}
                                    maxLength={LIMITS.note}
                                    value={draft}
                                    placeholder={tn('placeholder')}
                                    onChange={(e) => {
                                      setDraft(e.target.value);
                                      setWarn(null);
                                    }}
                                    onKeyDown={(e) => {
                                      if (e.key === 'Escape') {
                                        e.preventDefault();
                                        e.stopPropagation();
                                        // Con algo escrito sin guardar, el primer Esc avisa y el segundo lo descarta.
                                        if (warn !== 'esc' && dirty()) setWarn('esc');
                                        else close();
                                      }
                                      if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
                                        e.preventDefault();
                                        save();
                                      }
                                    }}
                                    data-testid="crew-note-input"
                                  />
                                  <span className="ui-help">{tn('keys')}
                                    <span className="cw-note-shift"> {tn('shift')}</span>
                                    <span className="cw-note-hold"> {tn('hold')}</span></span>
                                </label>
                                <p className="ui-help cw-note-warn" role="status" data-testid="crew-note-warn" data-warn={warn ?? undefined}>
                                  {warn === 'esc' ? tn('escAgain') : warn === 'busy' ? tn('busy') : ''}
                                </p>
                                <div className="cw-note-actions">
                                  <button type="button" className="btn" onClick={close} data-testid="crew-note-cancel">
                                    {tn('cancel')}
                                  </button>
                                  <button type="submit" className="btn btn-primary" disabled={!draft.trim() && !note} data-testid="crew-note-save">
                                    {tn('save')}
                                  </button>
                                </div>
                              </form>
                            </td>
                          </tr>
                        ) : note ? (
                          <tr className="cw-note-row">
                            <td colSpan={cols}>
                              <div
                                className="cw-note"
                                data-testid="crew-note"
                                data-line={no}
                                data-kind={line.kind}
                                data-from={noteSpan && noteSpan[0] < noteSpan[1] ? lineNo(f.lines[noteSpan[0]] as CodeLine) : undefined}
                              >
                                {noteSpan && noteSpan[0] < noteSpan[1] && <p className="cw-note-lines">{rangeLabel(f, noteSpan[0], noteSpan[1])}</p>}
                                <p className="cw-note-text">
                                  <span className="sr-only">{tn('mine')}: </span>
                                  {note.text}
                                </p>
                                {editable && (
                                  <div className="cw-note-actions">
                                    <button type="button" className="btn" onClick={(e) => openAt(f, i, e.currentTarget, false)} data-testid="crew-note-edit">
                                      {tn('edit')}
                                    </button>
                                    <button type="button" className="btn" onClick={() => remove(key)} data-testid="crew-note-delete">
                                      {tn('delete')}
                                    </button>
                                  </div>
                                )}
                              </div>
                            </td>
                          </tr>
                        ) : null}
                      </Fragment>
                    );
                    });
                    return tail ? [...rows, gapRows(f, tail, null)] : rows;
                  })()}
                </tbody>
              </table>
            </div>
          )}
        </details>
        );
      })}
    </div>
  );
}
