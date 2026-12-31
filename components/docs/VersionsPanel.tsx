'use client';

import LocalText from '@/components/ui/LocalText';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import type { DocsBlock, DocsVersionSummary } from '@/lib/docs-types';
import { formatDateTime, formatTimeAgo } from '@/lib/datetime';
import DocsBlocksView from './DocsBlocksView';
import DocsDiffView from './DocsDiffView';
import Icon from '@/components/app/icons';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
import { restorableIds, restoreBlock, restoredView, type RestoredBlockState } from '@/lib/docs-restore-block';

interface VersionDetail extends DocsVersionSummary {
  content: DocsBlock[];
}

/**
 * Historial de versiones (panel lateral del editor): lista con autor y hora,
 * vista previa de solo lectura y restaurar. "Guardar versión" fuerza un snapshot.
 */
export default function VersionsPanel({
  pageId,
  canEdit,
  onRestored,
  apiBase,
  fileHref,
  showTitle = true,
  getCurrent,
  applyBlocks,
}: {
  pageId: string;
  canEdit: boolean;
  onRestored: () => void;
  /** Base de las rutas de versiones (Notes: /api/notes/<id>). */
  apiBase?: string;
  /** URL de los archivos en la vista previa (Notes). */
  fileHref?: (blockId: string, opts?: { download?: boolean }) => string;
  /** false: el contenedor ya tiene su título (drawer de Notes). */
  showTitle?: boolean;
  /** Contenido actual de la página (para "Comparar con la actual"). */
  getCurrent?: () => DocsBlock[] | null;
  /** Pone bloques en el editor como un paso propio (restaurar un solo bloque; ⌘Z lo deshace). */
  applyBlocks?: (blocks: DocsBlock[]) => void;
}) {
  const base = apiBase ?? `/api/docs/pages/${pageId}`;
  const t = useTranslations('docs.versions');
  const locale = useLocale();
  const [rows, setRows] = useState<DocsVersionSummary[] | null>(null);
  const [preview, setPreview] = useState<VersionDetail | null>(null);
  /** Versión anterior a la abierta (para ver qué cambió en esa versión). */
  const [previous, setPrevious] = useState<VersionDetail | null>(null);
  /** 'changes' = qué cambió en esta versión; 'current' = contra la página actual; 'page' = la versión como se veía. */
  const [view, setView] = useState<'changes' | 'current' | 'page'>('changes');
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [saved, setSaved] = useState(false);

  const [loadError, setLoadError] = useState(false);
  /** Último bloque restaurado (el editor lo pinta en el próximo render; ver restoredView). */
  const [restored, setRestored] = useState<RestoredBlockState | null>(null);
  // Cuando el editor ya pintó lo restaurado, se anota qué pintó: desde ahí se compara con la página en vivo.
  useEffect(() => {
    if (!restored || restored.seen) return;
    const live = getCurrent?.();
    if (live && live !== restored.from) setRestored({ ...restored, seen: live });
    // getCurrent es nuevo en cada render del editor: corre cada vez que la página cambió.
  }, [restored, getCurrent]);
  const restoredNote = useRef<HTMLParagraphElement | null>(null);
  const restorable = useMemo(() => (preview ? restorableIds(preview.content) : new Set<string>()), [preview]);

  const load = useCallback(async () => {
    setLoadError(false);
    try {
      const res = await fetch(`${base}/versions`);
      if (!res.ok) throw new Error(String(res.status));
      const data = (await res.json()) as { rows: DocsVersionSummary[] };
      setRows(data.rows);
    } catch {
      // Antes un error se mostraba como "no hay versiones".
      setLoadError(true);
      setRows((prev) => prev ?? []);
    }
  }, [base]);

  useEffect(() => {
    load();
  }, [load]);

  async function saveVersion() {
    setBusy(true);
    try {
      const res = await fetch(`${base}/versions`, { method: 'POST' });
      if (res.ok) {
        setSaved(true);
        setTimeout(() => setSaved(false), 1500);
        await load();
      }
    } finally {
      setBusy(false);
    }
  }

  async function open(id: string) {
    const res = await fetch(`${base}/versions/${id}`);
    if (!res.ok) return;
    setPreview((await res.json()) as VersionDetail);
    setView('changes');
    setRestored(null);
    // La anterior en la lista (más vieja): base del "qué cambió".
    const i = rows?.findIndex((r) => r.id === id) ?? -1;
    const prevId = i >= 0 ? rows?.[i + 1]?.id : undefined;
    setPrevious(null);
    if (prevId) {
      const pr = await fetch(`${base}/versions/${prevId}`);
      if (pr.ok) setPrevious((await pr.json()) as VersionDetail);
    }
  }

  async function restore() {
    setConfirming(false);
    if (!preview) return;
    setBusy(true);
    try {
      const res = await fetch(`${base}/versions/${preview.id}/restore`, { method: 'POST' });
      if (res.ok) {
        setPreview(null);
        await load();
        onRestored();
      }
    } finally {
      setBusy(false);
    }
  }

  function restoreOne(blockId: string) {
    const now = getCurrent?.();
    if (!preview || !now || !applyBlocks) return;
    const next = restoreBlock(now, preview.content, blockId);
    if (!next) return;
    applyBlocks(next);
    setRestored({ from: now, to: next, seen: null });
    // El botón se va con el bloque restaurado: el foco pasa al aviso.
    requestAnimationFrame(() => restoredNote.current?.focus());
  }

  const current = restoredView(restored, getCurrent?.() ?? null);

  const who = (v: DocsVersionSummary) => v.author_name || v.author_email || t('unknownAuthor');

  if (preview) {
    return (
      <div className="docs-versions">
        <div className="docs-versions-head">
          <button type="button" className="btn btn-ghost btn-sm docs-versions-back" onClick={() => setPreview(null)}>
            <Icon name="back" size={14} />
            {t('back')}
          </button>
          {canEdit && (
            <button type="button" className="btn btn-primary btn-sm" onClick={() => setConfirming(true)} disabled={busy} aria-busy={busy || undefined}>
              {t('restore')}
            </button>
          )}
        </div>
        <ConfirmDialog
          open={confirming}
          title={t('restoreTitle')}
          body={t('restoreConfirm')}
          confirmLabel={t('restore')}
          cancelLabel={t('cancel')}
          busy={busy}
          onCancel={() => setConfirming(false)}
          onConfirm={() => void restore()}
        />
        <p className="docs-versions-meta">
          <LocalText>{formatDateTime(preview.created_at, locale)}</LocalText> · {who(preview)}
        </p>
        {preview.content.some((b) => b.type === 'synced') && <p className="ui-help docs-versions-synced">{t('syncedCurrent')}</p>}
        <div className="docs-versions-views" role="tablist" aria-label={t('viewLabel')}>
          <button type="button" role="tab" aria-selected={view === 'changes'} className={`docs-comments-tab${view === 'changes' ? ' active' : ''}`} onClick={() => setView('changes')}>
            {t('viewChanges')}
          </button>
          {getCurrent && (
            <button
              type="button"
              role="tab"
              aria-selected={view === 'current'}
              className={`docs-comments-tab${view === 'current' ? ' active' : ''}`}
              onClick={() => {
                setRestored(null);
                setView('current');
              }}
            >
              {t('viewCurrent')}
            </button>
          )}
          <button type="button" role="tab" aria-selected={view === 'page'} className={`docs-comments-tab${view === 'page' ? ' active' : ''}`} onClick={() => setView('page')}>
            {t('viewPage')}
          </button>
        </div>
        <div className="docs-versions-preview">
          <h3 className="docs-versions-title">{preview.title || t('untitled')}</h3>
          {view === 'page' ? (
            <DocsBlocksView blocks={preview.content} pageId={pageId} fileHref={fileHref} className="docs-prose" />
          ) : view === 'current' ? (
            // De esta versión a la actual: lo que se agregó después y lo que se quitó.
            <>
              <p className="ui-help docs-versions-restored" role="status" tabIndex={-1} ref={restoredNote}>
                {current.note ? t('blockRestored') : ''}
              </p>
              <DocsDiffView
                before={preview.content}
                after={current.after ?? preview.content}
                canRestore={canEdit && applyBlocks ? (id) => restorable.has(id) : undefined}
                onRestore={canEdit && applyBlocks ? restoreOne : undefined}
              />
            </>
          ) : (
            <DocsDiffView before={previous?.content ?? []} after={preview.content} />
          )}
          {view === 'changes' && !previous && <p className="ui-help docs-versions-first">{t('firstVersion')}</p>}
        </div>
      </div>
    );
  }

  return (
    <div className="docs-versions">
      <div className="docs-versions-head">
        {showTitle && <h2 className="docs-side-title">{t('title')}</h2>}
        {canEdit && (
          <button type="button" className="btn btn-secondary btn-sm" onClick={saveVersion} disabled={busy} aria-busy={busy || undefined}>
            {saved ? t('saved') : t('save')}
          </button>
        )}
      </div>
      {loadError ? (
        <div className="docs-versions-error" role="alert">
          <p className="ui-error">{t('loadError')}</p>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => load()}>
            {t('retry')}
          </button>
        </div>
      ) : rows === null ? (
        <div className="ui-loading-stack" aria-busy="true" aria-label={t('loading')}>
          <span className="ui-skeleton ui-skeleton-row" />
          <span className="ui-skeleton ui-skeleton-row" />
          <span className="ui-skeleton ui-skeleton-row" />
        </div>
      ) : rows.length === 0 ? (
        <p className="docs-versions-empty">{t('empty')}</p>
      ) : (
        <ul className="docs-versions-list">
          {rows.map((v) => (
            <li key={v.id}>
              <button type="button" className="docs-versions-row" onClick={() => open(v.id)}>
                <span className="docs-versions-when" title={formatDateTime(v.created_at, locale)}>
                  <LocalText>{formatTimeAgo(v.created_at, locale)}</LocalText>
                </span>
                <span className="docs-versions-who">
                  {who(v)}
                  {v.kind !== 'auto' && <span className="docs-versions-kind"> · {t(`kinds.${v.kind}`)}</span>}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
      <p className="docs-versions-note">{t('note')}</p>
    </div>
  );
}
