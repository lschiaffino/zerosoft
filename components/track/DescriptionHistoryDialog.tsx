'use client';

import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import type { DescriptionVersion } from '@/lib/track-description-history';
import { diffText } from '@/lib/docs-diff';
import { runsIntoPrevious } from './descriptionDiffGap';

/**
 * Historia de la descripción (como "Issue content history" de Linear): las versiones anteriores a la izquierda,
 * el texto de la elegida a la derecha y "Restore this version", que la vuelve a poner como descripción (la actual
 * queda guardada como una versión más). Con "Show changes" (prendido al abrir) el texto marca qué cambió entre esa
 * versión y la descripción de hoy: tachado lo que ya no está, subrayado lo que se agregó. Esc y el clic en el telón cierran.
 */
export default function DescriptionHistoryDialog({
  open,
  issueId,
  onClose,
  onRestore,
}: {
  open: boolean;
  issueId: string;
  onClose: () => void;
  /** La versión ya quedó como descripción en el servidor: la página muestra ese texto. */
  onRestore: (text: string) => void;
}) {
  const t = useTranslations('track.descriptionHistory');
  const locale = useLocale();
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const [rows, setRows] = useState<DescriptionVersion[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [picked, setPicked] = useState<string | null>(null);
  /** La descripción de hoy (null: el servidor no la mandó; se muestra el texto sin comparar). */
  const [now, setNow] = useState<string | null>(null);
  const [showChanges, setShowChanges] = useState(true);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const ctrl = new AbortController();
    setRows(null);
    setFailed(false);
    fetch(`/api/track/issues/description-history?issue=${encodeURIComponent(issueId)}`, { signal: ctrl.signal })
      .then(async (r) => {
        if (!r.ok) throw new Error('failed');
        const d = (await r.json()) as { rows: DescriptionVersion[]; current?: string };
        setRows(d.rows);
        setNow(typeof d.current === 'string' ? d.current : null);
        setPicked(d.rows[0]?.id ?? null);
      })
      .catch(() => {
        if (!ctrl.signal.aborted) setFailed(true);
      });
    return () => ctrl.abort();
  }, [open, issueId]);

  const when = (iso: string) => {
    const d = new Date(`${iso.replace(' ', 'T')}Z`);
    return Number.isNaN(d.getTime()) ? iso : d.toLocaleString(locale, { dateStyle: 'medium', timeStyle: 'short' });
  };
  const current = rows?.find((r) => r.id === picked) ?? null;
  // De la versión elegida a la descripción de hoy: 'del' es lo que ya no está, 'ins' lo que se agregó después.
  const segments = useMemo(() => (current && now !== null ? diffText(current.text, now) : null), [current, now]);
  const same = current !== null && now !== null && current.text === now;

  return (
    <dialog
      ref={ref}
      className="ui-modal ui-modal-wide track-dh"
      aria-labelledby={titleId}
      data-testid="track-description-history"
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      {open && (
        <>
          <div className="ui-modal-head">
            <h2 className="ui-modal-title" id={titleId}>
              {t('title')}
            </h2>
          </div>
          <div className="ui-modal-body track-dh-body">
            {failed ? (
              <p className="ui-help" role="alert">
                {t('error')}
              </p>
            ) : !rows ? (
              <p className="ui-help" aria-busy="true">
                {t('loading')}
              </p>
            ) : rows.length === 0 ? (
              <p className="ui-help" data-testid="track-dh-empty">
                {t('empty')}
              </p>
            ) : (
              <div className="track-dh-cols">
                <ul className="track-dh-list" role="list" aria-label={t('versions')}>
                  {rows.map((r) => (
                    <li key={r.id}>
                      <button
                        type="button"
                        className={`track-dh-item${r.id === picked ? ' is-on' : ''}`}
                        aria-pressed={r.id === picked}
                        data-testid="track-dh-version"
                        onClick={() => setPicked(r.id)}
                      >
                        <span className="track-dh-when">{when(r.createdAt)}</span>
                        <span className="track-dh-who">{r.replacedByName ? t('replacedBy', { name: r.replacedByName }) : t('replaced')}</span>
                      </button>
                    </li>
                  ))}
                </ul>
                <div className="track-dh-pane">
                  {segments ? (
                    <div className="track-dh-bar">
                      <label className="ui-check track-dh-toggle">
                        <input type="checkbox" checked={showChanges} data-testid="track-dh-changes" onChange={(e) => setShowChanges(e.target.checked)} />
                        <span>{t('showChanges')}</span>
                      </label>
                      {showChanges ? (
                        same ? (
                          <span className="track-dh-note" data-testid="track-dh-same">
                            {t('same')}
                          </span>
                        ) : (
                          <span className="track-dh-note" data-testid="track-dh-legend">
                            <span className="track-dh-del">{t('removed')}</span>
                            <span className="track-dh-ins">{t('added')}</span>
                          </span>
                        )
                      ) : null}
                    </div>
                  ) : null}
                  <div
                    className="track-dh-text"
                    data-testid="track-dh-text"
                    data-changes={segments && showChanges ? 'on' : 'off'}
                    tabIndex={0}
                    aria-label={segments && showChanges ? t('changes') : t('text')}
                  >
                    {segments && showChanges
                      ? segments.map((seg, i) =>
                          seg.op === 'ins' ? (
                            <ins key={i} className={`track-dh-ins${runsIntoPrevious(segments[i - 1], seg) ? ' is-after-change' : ''}`}>
                              {seg.text}
                            </ins>
                          ) : seg.op === 'del' ? (
                            <del key={i} className={`track-dh-del${runsIntoPrevious(segments[i - 1], seg) ? ' is-after-change' : ''}`}>
                              {seg.text}
                            </del>
                          ) : (
                            <span key={i}>{seg.text}</span>
                          ),
                        )
                      : current?.text}
                  </div>
                </div>
              </div>
            )}
          </div>
          <div className="ui-modal-foot">
            <button type="button" className="btn btn-sm" data-testid="track-dh-close" onClick={onClose}>
              {t('close')}
            </button>
            {current ? (
              <button
                type="button"
                className="btn btn-sm btn-primary"
                data-testid="track-dh-restore"
                disabled={busy}
                aria-busy={busy}
                onClick={() => {
                  setBusy(true);
                  fetch('/api/track/issues/description-history', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ issue: issueId, version: current.id }),
                  })
                    .then((r) => {
                      if (!r.ok) throw new Error('failed');
                      onRestore(current.text);
                      onClose();
                    })
                    .catch(() => setFailed(true))
                    .finally(() => setBusy(false));
                }}
              >
                {t('restore')}
              </button>
            ) : null}
          </div>
        </>
      )}
    </dialog>
  );
}
