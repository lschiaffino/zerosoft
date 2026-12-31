'use client';

import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import { useRouter } from '@/i18n/navigation';
import { useDismiss } from '@/components/groups/wa/useDismiss';
import { keepShown, nextSelection } from './recordSelectionModel';
import SelectAllMatching, { useListQuery, type MatchingSelection } from './SelectAllMatching';

/** Objetos con selección liviana en su tabla: por ahora, solo para Agregar a lista (la página o toda la vista). */
export type SelectionEntity = 'tickets' | 'leads';

interface Selection {
  selected: Set<string>;
  rowIds: string[];
  toggle: (id: string) => void;
  toggleAll: () => void;
}

const Ctx = createContext<Selection | null>(null);

/**
 * Selección de filas de tickets o leads con la acción "Agregar a lista" de HubSpot: casillas en la tabla
 * y una barra abajo con las listas estáticas del objeto que la persona ve. Sin listas no hay casillas
 * (no habría nada que hacer con la selección). El server vuelve a mirar que cada registro sea visible.
 */
export function RecordSelectionProvider({
  entity,
  rowIds,
  lists,
  total,
  children,
}: {
  entity: SelectionEntity;
  rowIds: string[];
  /** Listas estáticas del mismo objeto que la persona ve. */
  lists: Array<{ id: string; name: string }>;
  /** Cuántos muestra la tabla en total (todas las páginas): con más que la página, "Elegir los N de esta vista". */
  total?: number;
  children: ReactNode;
}) {
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [notice, setNotice] = useState<string | null>(null);
  // "Elegir los N de esta vista": la acción va sobre la query del listado (el server la vuelve a evaluar).
  const [matching, setMatching] = useState<MatchingSelection | null>(null);
  const listQuery = useListQuery();
  const key = rowIds.join(',');
  useEffect(() => {
    setSelected((prev) => keepShown(prev, key ? key.split(',') : []));
  }, [key]);
  // Otro filtro, orden o vista: la selección de la vista anterior ya no vale.
  useEffect(() => setMatching(null), [listQuery]);
  const liveMatching = matching && matching.query === listQuery ? matching : null;
  const allShown = rowIds.length > 0 && rowIds.every((id) => selected.has(id));

  const value = useMemo<Selection | null>(
    () =>
      lists.length
        ? {
            selected,
            rowIds,
            toggle: (id) => {
              setNotice(null);
              setMatching(null);
              setSelected((prev) => nextSelection(prev, rowIds, id));
            },
            toggleAll: () => {
              setNotice(null);
              setMatching(null);
              setSelected((prev) => nextSelection(prev, rowIds, 'all'));
            },
          }
        : null,
    // rowIds cambia de identidad en cada render del server; la clave alcanza.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [selected, key, lists.length],
  );

  return (
    <Ctx.Provider value={value}>
      {value && rowIds.length > 0 && <SelectAllMobile />}
      {value && allShown && total !== undefined && (
        <SelectAllMatching
          entity={entity}
          pageCount={rowIds.length}
          total={total}
          matching={liveMatching}
          onMatching={setMatching}
          onClear={() => {
            setMatching(null);
            setSelected(new Set());
          }}
        />
      )}
      {children}
      {value && selected.size > 0 && (
        <AddToListBar
          entity={entity}
          ids={[...selected]}
          matching={liveMatching}
          lists={lists}
          onClear={() => {
            setMatching(null);
            setSelected(new Set());
          }}
          onDone={(text) => {
            setMatching(null);
            setSelected(new Set());
            setNotice(text);
          }}
        />
      )}
      {notice && selected.size === 0 && (
        <p className="muted bulk-notice" role="status" data-testid="bulk-notice">
          {notice}
        </p>
      )}
    </Ctx.Provider>
  );
}

/** Casilla de la cabecera: elige o suelta todas las filas de la página. */
export function SelectAllHead() {
  const t = useTranslations('crm');
  const sel = useContext(Ctx);
  if (!sel) return null;
  const all = sel.rowIds.length > 0 && sel.rowIds.every((id) => sel.selected.has(id));
  return (
    <th scope="col" className="cell-check rs-check">
      <input type="checkbox" className="row-check" checked={all} onChange={sel.toggleAll} aria-label={t('common.all')} data-testid="record-select-all" />
    </th>
  );
}

/** En el teléfono la tabla son tarjetas y la cabecera no se ve: la casilla de elegir todas va arriba (como en Listas). */
function SelectAllMobile() {
  const t = useTranslations('crm');
  const sel = useContext(Ctx);
  if (!sel) return null;
  const all = sel.rowIds.length > 0 && sel.rowIds.every((id) => sel.selected.has(id));
  return (
    <label className="crm-lists-selectall">
      <input type="checkbox" className="row-check" checked={all} onChange={sel.toggleAll} data-testid="record-select-all-mobile" />
      <span>{t('bulkBar.selectAllShown', { count: sel.rowIds.length })}</span>
    </label>
  );
}

/** Casilla de una fila. */
export function SelectRowCell({ id, label }: { id: string; label: string }) {
  const sel = useContext(Ctx);
  if (!sel) return null;
  return (
    <td className="cell-check rs-check">
      <input type="checkbox" className="row-check" checked={sel.selected.has(id)} onChange={() => sel.toggle(id)} aria-label={label} data-testid="record-select" />
    </td>
  );
}

/** Una fila de la tabla con su casilla primero (`rs-row`, para el CSS de las tarjetas); elegida, queda marcada (`is-selected`). */
export function SelectableRow({ id, label, testId, children }: { id: string; label: string; testId: string; children: ReactNode }) {
  const sel = useContext(Ctx);
  return (
    <tr className={sel ? (sel.selected.has(id) ? 'rs-row is-selected' : 'rs-row') : undefined} data-testid={testId} data-record-id={id}>
      <SelectRowCell id={id} label={label} />
      {children}
    </tr>
  );
}

function AddToListBar({
  entity,
  ids,
  matching,
  lists,
  onClear,
  onDone,
}: {
  entity: SelectionEntity;
  ids: string[];
  /** "Elegir los N de esta vista": se manda la query en vez de los ids. */
  matching: MatchingSelection | null;
  lists: Array<{ id: string; name: string }>;
  onClear: () => void;
  onDone: (notice: string) => void;
}) {
  const t = useTranslations('crm');
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [listId, setListId] = useState('');
  const bar = useRef<HTMLDivElement>(null);
  useDismiss(
    open,
    (reason) => {
      setOpen(false);
      if (reason === 'escape') bar.current?.querySelector<HTMLElement>('[data-panel="list"]')?.focus();
    },
    [bar],
  );
  useEffect(() => {
    if (open) bar.current?.querySelector<HTMLElement>('.bk-pop select')?.focus();
  }, [open]);

  async function add() {
    if (!listId) return;
    setBusy(true);
    setError(null);
    const res = await fetch(`/api/crm/lists/${listId}/members`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(matching ? { matching: { query: matching.query } } : { recordIds: ids }),
    }).catch(() => null);
    const data = (await res?.json().catch(() => null)) as { count?: number; error?: string } | null;
    setBusy(false);
    if (!res?.ok) {
      const code = data?.error;
      setError(code && t.has(`errors.${code}`) ? t(`errors.${code}` as 'errors.generic') : t('errors.generic'));
      return;
    }
    setOpen(false);
    onDone(t(entity === 'tickets' ? 'bulkBar.addedToListTickets' : 'bulkBar.addedToListLeads', { count: Number(data?.count ?? 0) }));
    router.refresh();
  }

  const label = t('bulkBar.addToList');
  return (
    <div className="bulk-bar hs-bulk" role="toolbar" aria-label={t('bulkBar.label')} ref={bar} data-testid="crm-bulk-bar">
      <span className="bulk-count" data-testid="bulk-count">
        {t('contacts.bulk.selected', { count: matching ? matching.count : ids.length })}
      </span>
      <span className="bk-action">
        <button
          type="button"
          className={`bulk-btn${open ? ' is-open' : ''}`}
          aria-expanded={open}
          aria-haspopup="dialog"
          disabled={busy}
          onClick={() => {
            setError(null);
            setOpen((o) => !o);
          }}
          data-panel="list"
          data-testid="bulk-list"
        >
          {label}
        </button>
        {open && (
          <div className="bk-pop" role="dialog" aria-label={label}>
            <div className="bk-form">
              <select
                className="filter-select"
                value={listId}
                onChange={(e) => setListId(e.target.value)}
                aria-label={t('bulkBar.list')}
                disabled={busy}
                data-testid="bulk-list-select"
              >
                <option value="">{t('bulkBar.pickList')}</option>
                {lists.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.name}
                  </option>
                ))}
              </select>
              <button type="button" className="bulk-btn" disabled={busy || !listId} onClick={add} data-testid="bulk-list-add">
                {t('bulkBar.add')}
              </button>
            </div>
            {error && (
              <p className="bulk-error" role="alert">
                {error}
              </p>
            )}
          </div>
        )}
      </span>
      <button type="button" className="bulk-btn bk-clear" disabled={busy} onClick={onClear} aria-label={t('bulkBar.clear')} title={t('bulkBar.clear')} data-testid="bulk-clear">
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" aria-hidden="true">
          <path d="M6 6l12 12M18 6L6 18" />
        </svg>
      </button>
    </div>
  );
}
