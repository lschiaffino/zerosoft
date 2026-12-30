'use client';

import LocalText from '@/components/ui/LocalText';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { formatDate } from '@/lib/utils';
import type { DocsPageSummary } from '@/lib/docs-types';
import { filterTrash, runEach } from '@/lib/docs-trash';
import DocsPageIcon from './DocsPageIcon';
import '@/styles/docs-trash.css';

interface DocsTrashListProps {
  pages: DocsPageSummary[];
  /** Borrar para siempre es solo para admins del workspace. */
  canDelete?: boolean;
  labels: {
    restore: string;
    deleteForever: string;
  };
}

/** Con más páginas que esto en la papelera aparece el buscador. */
const SEARCH_FROM = 6;

export default function DocsTrashList({ pages, canDelete = true, labels }: DocsTrashListProps) {
  const t = useTranslations('docs');
  const locale = useLocale();
  const router = useRouter();
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  const [bulk, setBulk] = useState<'restore' | 'delete' | null>(null);
  const [confirmBulkDelete, setConfirmBulkDelete] = useState(false);
  const [failedCount, setFailedCount] = useState(0);
  /** Página que espera confirmar "Eliminar para siempre" desde su fila. */
  const [confirmOne, setConfirmOne] = useState<DocsPageSummary | null>(null);
  const allRef = useRef<HTMLInputElement | null>(null);

  const visible = useMemo(() => filterTrash(pages, query, t('untitled')), [pages, query, t]);
  // Solo lo que se ve cuenta: lo que la búsqueda esconde o ya salió de la papelera deja de estar elegido.
  const chosen = useMemo(() => visible.filter((p) => selected.has(p.id)).map((p) => p.id), [visible, selected]);
  const allChosen = visible.length > 0 && chosen.length === visible.length;

  useEffect(() => {
    if (allRef.current) allRef.current.indeterminate = chosen.length > 0 && !allChosen;
  }, [chosen.length, allChosen]);

  const toggle = (id: string) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const toggleAll = () => setSelected(allChosen ? new Set() : new Set(visible.map((p) => p.id)));

  const restoreOne = async (pageId: string) => {
    const res = await fetch(`/api/docs/pages/${pageId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ archived: false }),
    });
    return res.ok;
  };

  const deleteOne = async (pageId: string) => {
    const res = await fetch(`/api/docs/pages/${pageId}`, { method: 'DELETE' });
    // Borrar una página se lleva sus subpáginas: si una elegida ya no está, ya se borró.
    return res.ok || res.status === 404;
  };

  const restore = async (pageId: string) => {
    setPendingId(pageId);
    try {
      if (await restoreOne(pageId)) router.refresh();
    } finally {
      setPendingId(null);
    }
  };

  const deleteForever = async (pageId: string) => {
    setPendingId(pageId);
    try {
      if (await deleteOne(pageId)) router.refresh();
    } finally {
      setPendingId(null);
      setConfirmOne(null);
    }
  };

  const runBulk = async (kind: 'restore' | 'delete') => {
    const ids = chosen;
    if (!ids.length) return;
    setBulk(kind);
    setFailedCount(0);
    try {
      const failed = await runEach(ids, kind === 'restore' ? restoreOne : deleteOne);
      setFailedCount(failed.length);
      // Las que fallaron quedan elegidas para reintentar.
      setSelected(new Set(failed));
      if (failed.length < ids.length) router.refresh();
    } finally {
      setBulk(null);
      setConfirmBulkDelete(false);
    }
  };

  const busy = bulk !== null;

  return (
    <div className="docs-trash-body" data-testid="docs-trash-list">
      {/* Con texto escrito sigue visible aunque la papelera baje de SEARCH_FROM: si no, el filtro quedaría sin forma de borrarse. */}
      {(pages.length >= SEARCH_FROM || query !== '') && (
        <input
          type="search"
          className="input docs-trash-search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Escape' && query) {
              e.preventDefault();
              setQuery('');
            }
          }}
          placeholder={t('trash.search')}
          aria-label={t('trash.search')}
          data-testid="docs-trash-search"
        />
      )}
      <div className="docs-trash-tools">
        <label className="docs-trash-check docs-trash-check-all">
          <input
            ref={allRef}
            type="checkbox"
            checked={allChosen}
            disabled={busy || visible.length === 0}
            onChange={toggleAll}
            aria-label={t('trash.selectAll')}
            data-testid="docs-trash-select-all"
          />
          {chosen.length === 0 && <span aria-hidden="true">{t('trash.selectAll')}</span>}
        </label>
        {chosen.length > 0 && (
          <div className="docs-trash-bulk" role="toolbar" aria-label={t('trash.selectedCount', { count: chosen.length })}>
            <span className="docs-trash-bulk-count" aria-live="polite">
              {t('trash.selectedCount', { count: chosen.length })}
            </span>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              disabled={busy}
              aria-busy={bulk === 'restore' || undefined}
              onClick={() => void runBulk('restore')}
              data-testid="docs-trash-restore-selected"
            >
              {labels.restore}
            </button>
            {canDelete && (
              <button
                type="button"
                className="btn btn-ghost btn-danger btn-sm"
                disabled={busy}
                onClick={() => setConfirmBulkDelete(true)}
                data-testid="docs-trash-delete-selected"
              >
                {labels.deleteForever}
              </button>
            )}
            <button type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={() => setSelected(new Set())}>
              {t('trash.clearSelection')}
            </button>
          </div>
        )}
      </div>
      {failedCount > 0 && (
        <p className="ui-notice docs-trash-error" role="alert">
          {t('trash.bulkFailed', { count: failedCount })}
        </p>
      )}
      {visible.length === 0 ? (
        <p className="docs-trash-nomatch">{t('trash.noMatch')}</p>
      ) : (
        <ul className="docs-trash-list">
          {visible.map((page) => {
            const title = page.title || t('untitled');
            const rowBusy = pendingId === page.id || busy;
            return (
              <li key={page.id} className={`docs-trash-row docs-trash-selectable${selected.has(page.id) ? ' is-selected' : ''}`}>
                <label className="docs-trash-check">
                  <input
                    type="checkbox"
                    checked={selected.has(page.id)}
                    disabled={busy}
                    onChange={() => toggle(page.id)}
                    aria-label={t('trash.selectPage', { title })}
                  />
                </label>
                <span className="docs-trash-title">
                  <DocsPageIcon icon={page.icon} pageId={page.id} size={16} />
                  {title}
                </span>
                <span className="docs-trash-date num"><LocalText>{formatDate(page.updated_at, locale)}</LocalText></span>
                <span className="docs-trash-actions">
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    disabled={rowBusy}
                    aria-busy={pendingId === page.id || undefined}
                    onClick={() => restore(page.id)}
                  >
                    {labels.restore}
                  </button>
                  {canDelete && (
                    <button
                      type="button"
                      className="btn btn-ghost btn-danger btn-sm"
                      disabled={rowBusy}
                      onClick={() => setConfirmOne(page)}
                      data-testid="docs-trash-delete-one"
                    >
                      {labels.deleteForever}
                    </button>
                  )}
                </span>
              </li>
            );
          })}
        </ul>
      )}
      {/* Montado solo mientras pregunta: un solo <dialog> en la página a la vez. */}
      {confirmOne && (
        <ConfirmDialog
          open
          title={t('trash.deleteOneTitle', { title: confirmOne.title || t('untitled') })}
          body={t('trash.deleteOneBody')}
          confirmLabel={labels.deleteForever}
          cancelLabel={t('trash.cancel')}
          danger
          busy={pendingId === confirmOne.id}
          onConfirm={() => void deleteForever(confirmOne.id)}
          onCancel={() => setConfirmOne(null)}
        />
      )}
      <ConfirmDialog
        open={confirmBulkDelete}
        title={t('trash.deleteSelectedTitle', { count: chosen.length })}
        body={t('trash.deleteSelectedBody')}
        confirmLabel={labels.deleteForever}
        cancelLabel={t('trash.cancel')}
        danger
        busy={bulk === 'delete'}
        onConfirm={() => void runBulk('delete')}
        onCancel={() => setConfirmBulkDelete(false)}
      />
    </div>
  );
}
