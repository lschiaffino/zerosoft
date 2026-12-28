'use client';

import { useCallback, useEffect, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
import LocalDate from '@/components/ui/LocalDate';
import type { ImportHistoryItem } from '@/lib/crm-import-history';
import { IMPORT_DONE_EVENT } from './import-events';

/**
 * Importaciones CSV anteriores (como Contactos › Importar › Importaciones en
 * HubSpot): quién, cuándo, qué objeto, archivo y totales. Cada una baja su
 * archivo de errores (las filas originales con el motivo) y se puede deshacer:
 * los registros que creó van a la papelera.
 */
export default function ImportHistory() {
  const t = useTranslations('crm.importHistory');
  const tc = useTranslations('crm');
  const locale = useLocale();
  const [rows, setRows] = useState<ImportHistoryItem[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [confirm, setConfirm] = useState<ImportHistoryItem | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);

  const load = useCallback(async () => {
    setFailed(false);
    const res = await fetch('/api/crm/import/history', { cache: 'no-store' }).catch(() => null);
    if (!res || !res.ok) {
      setFailed(true);
      return;
    }
    setRows(((await res.json()) as { rows: ImportHistoryItem[] }).rows);
  }, []);

  useEffect(() => {
    void load();
    const onDone = () => void load();
    window.addEventListener(IMPORT_DONE_EVENT, onDone);
    return () => window.removeEventListener(IMPORT_DONE_EVENT, onDone);
  }, [load]);

  async function undo() {
    if (!confirm) return;
    setBusy(true);
    setNotice(null);
    const res = await fetch('/api/crm/import/history/undo', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ id: confirm.id }),
    }).catch(() => null);
    setBusy(false);
    setConfirm(null);
    if (!res || !res.ok) {
      setNotice({ kind: 'error', text: t('undoError') });
      return;
    }
    const { deleted } = (await res.json()) as { deleted: number };
    setNotice({ kind: 'ok', text: t('undoDone', { count: deleted }) });
    await load();
  }

  if (failed && !rows) {
    return (
      <div className="imp-hist" data-testid="crm-import-history" data-state="error">
        <p className="form-error" role="alert">
          {t('loadError')}
        </p>
        <button type="button" className="btn btn-small" onClick={() => void load()}>
          {t('retry')}
        </button>
      </div>
    );
  }
  if (!rows) {
    return (
      <p className="muted imp-hist" data-testid="crm-import-history" data-state="loading" aria-busy="true">
        {t('loading')}
      </p>
    );
  }

  return (
    <div className="imp-hist" data-testid="crm-import-history" data-state="ready">
      {notice && (
        <p className={notice.kind === 'error' ? 'form-error' : 'muted'} role={notice.kind === 'error' ? 'alert' : 'status'} data-testid="crm-import-history-notice">
          {notice.text}
        </p>
      )}
      {rows.length === 0 ? (
        <p className="muted" data-testid="crm-import-history-empty">
          {t('empty')}
        </p>
      ) : (
        <ul className="imp-hist-list">
          {rows.map((r) => (
            <li key={r.id} className="imp-hist-row" data-testid="crm-import-row" data-import-id={r.id} data-undone={r.undoneAt ? 'true' : 'false'}>
              <div className="imp-hist-info">
                <span className="imp-hist-title">
                  <span className="imp-hist-entity">{tc.has(`settings.entities.${r.entity}`) ? tc(`settings.entities.${r.entity}`) : r.entity}</span>
                  <span className="muted imp-hist-file" title={r.fileName || undefined}>
                    {r.fileName || t('pasted')}
                  </span>
                </span>
                <span className="muted imp-hist-meta">
                  <LocalDate value={r.createdAt} locale={locale} />
                  {r.actorName ? ` · ${t('by', { name: r.actorName })}` : ''}
                </span>
              </div>
              <dl className="imp-hist-counts">
                {(['created', 'updated', 'skipped', 'errors'] as const).map((k) => (
                  <div key={k} className="imp-hist-count" data-col={k}>
                    <dt className="muted">{t(`counts.${k}`)}</dt>
                    <dd className="mono" data-testid={`crm-import-${k}`}>
                      {r[k]}
                    </dd>
                  </div>
                ))}
              </dl>
              <div className="imp-hist-actions">
                {r.undoneAt && (
                  <span className="muted imp-hist-undone" data-testid="crm-import-undone">
                    {t('undone', { count: r.undoneCount })}
                  </span>
                )}
                {r.errors > 0 && (
                  <a
                    className="btn btn-small btn-ghost"
                    href={`/api/crm/import/history/errors?id=${encodeURIComponent(r.id)}&locale=${locale}`}
                    download
                    data-testid="crm-import-download-errors"
                  >
                    {t('downloadErrors')}
                  </a>
                )}
                {r.canUndo && (
                  <button
                    type="button"
                    className="btn btn-small"
                    onClick={() => {
                      setNotice(null);
                      setConfirm(r);
                    }}
                    data-testid="crm-import-undo"
                  >
                    {t('undo')}
                  </button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
      <ConfirmDialog
        open={!!confirm}
        danger
        busy={busy}
        title={t('confirmTitle')}
        body={confirm ? t('confirmBody', { count: confirm.remaining }) : null}
        confirmLabel={busy ? t('undoing') : t('confirmCta', { count: confirm?.remaining ?? 0 })}
        cancelLabel={tc('common.cancel')}
        onConfirm={() => void undo()}
        onCancel={() => setConfirm(null)}
      />
    </div>
  );
}
