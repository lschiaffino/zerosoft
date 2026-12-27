'use client';

import { useCallback, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import PageHeader from '@/components/ui/PageHeader';
import EmptyState from '@/components/ui/EmptyState';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
import LocalText from '@/components/ui/LocalText';
import type { DeletedIssue } from '@/lib/track-trash';
import { api, fmtWhen } from './planning/shared';

const DAY_MS = 86_400_000;

/** Días enteros que le quedan en la papelera (0 = se va hoy). */
export function daysLeft(purgeAt: string, now: number): number {
  return Math.max(0, Math.ceil((new Date(purgeAt).getTime() - now) / DAY_MS));
}

/**
 * "Borrados hace poco" de un team: un renglón por borrado, con Restaurar (vuelve con sus sub-issues, comentarios
 * y adjuntos) y Borrar del todo (solo owner/admin, con confirmación). La lista se actualiza sin recargar.
 */
export default function DeletedIssues({
  projectId,
  teamName,
  teamHref,
  initial,
  days,
  canRestore,
  canPurge,
}: {
  projectId: string;
  teamName: string;
  teamHref: string;
  initial: { rows: DeletedIssue[]; total: number };
  days: number;
  canRestore: boolean;
  canPurge: boolean;
}) {
  const t = useTranslations('track.trash');
  const locale = useLocale();
  const [data, setData] = useState(initial);
  const [busy, setBusy] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<DeletedIssue | null>(null);
  const [notice, setNotice] = useState<{ text: string; error?: boolean } | null>(null);
  const url = `/api/track/projects/${projectId}/deleted-issues`;

  const reload = useCallback(async () => {
    const r = await api<{ rows: DeletedIssue[]; total: number }>(url);
    if (r.ok) setData({ rows: r.data.rows, total: r.data.total });
  }, [url]);

  const act = async (issue: DeletedIssue, kind: 'restore' | 'purge') => {
    setBusy(issue.id);
    setNotice(null);
    const r = kind === 'restore' ? await api(url, 'POST', { issueId: issue.id }) : await api(`${url}?issueId=${encodeURIComponent(issue.id)}`, 'DELETE');
    setBusy(null);
    setConfirm(null);
    if (!r.ok) {
      setNotice({ text: r.status === 403 ? t('forbidden') : t('error'), error: true });
      // Otra persona pudo restaurarlo o borrarlo recién: la lista dice lo que hay.
      if (r.status === 404) void reload();
      return;
    }
    setData((d) => ({ rows: d.rows.filter((x) => x.id !== issue.id), total: Math.max(0, d.total - 1) }));
    setNotice({ text: t(kind === 'restore' ? 'restored' : 'purged', { id: issue.identifier }) });
    void reload();
  };

  const now = Date.now();
  return (
    <div className="app-page track-page track-trash" data-testid="track-trash">
      <PageHeader title={t('title')} description={t('desc', { days })} back={{ href: teamHref, label: t('back', { team: teamName }) }} />
      <p className={`track-trash-notice${notice?.error ? ' is-error' : ''}`} role="status" aria-live="polite" data-testid="track-trash-notice">
        {notice?.text ?? ''}
      </p>
      {data.rows.length === 0 ? (
        <EmptyState title={t('emptyTitle')} body={t('emptyBody', { days })} product="track" />
      ) : (
        <>
          <ul className="tp-issue-rows track-trash-rows" role="list" aria-label={t('listLabel')} data-testid="track-trash-rows">
            {data.rows.map((i) => (
              <li key={i.id} className="tp-issue-row track-trash-row" data-testid="track-trash-row" data-issue-id={i.id}>
                <span className="track-identifier">{i.identifier}</span>
                <span className="tp-issue-title track-trash-title">{i.title}</span>
                {i.sub_issues > 0 && <span className="tp-issue-meta track-trash-subs">{t('subIssues', { count: i.sub_issues })}</span>}
                <span className="track-trash-spacer" />
                <span className="tp-issue-meta">
                  <LocalText>
                    {i.deleted_by_name
                      ? t('deletedBy', { when: fmtWhen(i.deleted_at, locale), name: i.deleted_by_name })
                      : t('deletedAt', { when: fmtWhen(i.deleted_at, locale) })}
                  </LocalText>
                </span>
                <span className="track-trash-left">
                  <LocalText>{t('daysLeft', { count: daysLeft(i.purge_at, now) })}</LocalText>
                </span>
                {canRestore && (
                  <button
                    type="button"
                    className="btn btn-sm"
                    disabled={busy === i.id}
                    onClick={() => void act(i, 'restore')}
                    aria-label={t('restoreLabel', { id: i.identifier })}
                    data-testid="track-trash-restore"
                  >
                    {t('restore')}
                  </button>
                )}
                {canPurge && (
                  <button
                    type="button"
                    className="btn btn-sm btn-danger"
                    disabled={busy === i.id}
                    onClick={() => setConfirm(i)}
                    aria-label={t('purgeLabel', { id: i.identifier })}
                    data-testid="track-trash-purge"
                  >
                    {t('purge')}
                  </button>
                )}
              </li>
            ))}
          </ul>
          {data.total > data.rows.length && <p className="ui-help">{t('more', { shown: data.rows.length, total: data.total })}</p>}
        </>
      )}
      <ConfirmDialog
        open={confirm !== null}
        title={confirm ? t('confirmTitle', { id: confirm.identifier }) : ''}
        body={t('confirmBody')}
        confirmLabel={t('purge')}
        cancelLabel={t('cancel')}
        danger
        busy={confirm !== null && busy === confirm.id}
        onConfirm={() => confirm && void act(confirm, 'purge')}
        onCancel={() => setConfirm(null)}
      />
    </div>
  );
}
