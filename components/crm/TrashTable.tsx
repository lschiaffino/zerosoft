'use client';

import { useState, type ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import { Link, useRouter } from '@/i18n/navigation';
import type { TrashEntity } from '@/lib/crm-trash';
import PrivateRecord from './PrivateRecord';

export interface TrashTableRow {
  id: string;
  entity: TrashEntity;
  label: string;
  owner: string;
  deletedBy: string;
  deletedAt: string;
  daysLeft: number;
  /** Merge: empresa en la que se fusionó (null si fue un borrado común). */
  /** `private`: una empresa que la persona no ve (sin id ni nombre). */
  mergedInto?: { id: string | null; name: string | null; private?: boolean } | null;
}

interface TrashTableProps {
  rows: TrashTableRow[];
  /** Borrar para siempre / vaciar: solo admins. */
  canPurge: boolean;
  /**
   * Lo que se ve sin filas. Va adentro de la tabla (no en la página) para que el
   * aviso "Restaurado · Abrir" siga a la vista al restaurar la última fila.
   */
  empty?: ReactNode;
}

const RECORD_PATH: Record<TrashEntity, string> = {
  contact: '/app/crm/contacts',
  company: '/app/crm/companies',
  deal: '/app/crm/deals',
  lead: '/app/crm/leads',
  ticket: '/app/crm/tickets',
  activity: '/app/crm/tasks',
  product: '/app/crm/products',
  quote: '/app/crm/quotes',
  object_record: '/app/crm/objects',
};

/** Dónde abrir lo restaurado: los productos no tienen página propia (el catálogo, buscado por nombre). */
function restoredHref(row: TrashTableRow, recordId: string, objectSlug?: string): string | undefined {
  if (row.entity === 'product') return `${RECORD_PATH.product}?q=${encodeURIComponent(row.label)}`;
  if (row.entity === 'object_record') return objectSlug ? `${RECORD_PATH.object_record}/${objectSlug}/${recordId}` : undefined;
  return `${RECORD_PATH[row.entity]}/${recordId}`;
}

/** Tabla de la papelera: restaurar, borrar para siempre y vaciar. */
export default function TrashTable({ rows, canPurge, empty = null }: TrashTableProps) {
  const t = useTranslations('crm');
  const router = useRouter();
  const [busyId, setBusyId] = useState<string | null>(null);
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [confirmAll, setConfirmAll] = useState(false);
  const [notice, setNotice] = useState<{ text: string; href?: string } | null>(null);

  async function restore(row: TrashTableRow) {
    setBusyId(row.id);
    setNotice(null);
    const res = await fetch(`/api/crm/trash/${row.id}/restore`, { method: 'POST' }).catch(() => null);
    setBusyId(null);
    const data = (await res?.json().catch(() => null)) as {
      error?: string;
      recordId?: string;
      objectSlug?: string;
      existing?: { id: string; name: string } | null;
    } | null;
    if (!res?.ok && data?.error === 'contact_email_taken') {
      // Otro contacto usa ese email ahora: se dice cuál solo si esta persona lo ve.
      setNotice({
        text: t('errors.trash_email_taken'),
        href: data.existing ? `${RECORD_PATH.contact}/${data.existing.id}` : undefined,
      });
      return;
    }
    if (!res?.ok) {
      setNotice({ text: data?.error === 'trash_conflict' ? t('errors.trash_conflict') : t('errors.generic') });
      return;
    }
    setNotice({ text: t('trash.restored'), href: data?.recordId ? restoredHref(row, data.recordId, data.objectSlug) : undefined });
    router.refresh();
  }

  async function purge(body: { ids: string[] } | { all: true }) {
    setBusyId('ids' in body ? body.ids[0] : '*');
    setNotice(null);
    const res = await fetch('/api/crm/trash', {
      method: 'DELETE',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    }).catch(() => null);
    setBusyId(null);
    setConfirmId(null);
    setConfirmAll(false);
    if (!res?.ok) {
      setNotice({ text: res?.status === 403 ? t('errors.forbidden') : t('errors.generic') });
      return;
    }
    router.refresh();
  }

  return (
    <>
      {((canPurge && rows.length > 0) || notice) && (
        <div className="trash-bar">
          {notice ? (
            <p className="muted" role="status">
              {notice.text}
              {notice.href && (
                <>
                  {' '}
                  <Link href={notice.href}>{t('trash.open')}</Link>
                </>
              )}
            </p>
          ) : (
            <span />
          )}
          {canPurge &&
            rows.length > 0 &&
            (confirmAll ? (
              <span className="trash-confirm">
                <span className="muted">{t('trash.emptyBinConfirm', { count: rows.length })}</span>
                <button type="button" className="btn btn-danger btn-sm" disabled={busyId !== null} onClick={() => purge({ all: true })}>
                  {t('common.yes')}
                </button>
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => setConfirmAll(false)}>
                  {t('common.no')}
                </button>
              </span>
            ) : (
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setConfirmAll(true)}>
                {t('trash.emptyBin')}
              </button>
            ))}
        </div>
      )}

      {rows.length === 0 ? (
        empty
      ) : (
        <div className="table-wrap">
          <table className="table crm-table crm-stack trash-table">
            <thead>
              <tr>
                <th>{t('trash.col.name')}</th>
                <th>{t('trash.col.type')}</th>
                <th>{t('trash.col.owner')}</th>
                <th>{t('trash.col.deletedBy')}</th>
                <th className="num cell-date">{t('trash.col.deletedAt')}</th>
                <th className="num">{t('trash.col.left')}</th>
                <th className="cell-actions-head">
                  <span className="sr-only">{t('contacts.table.actions')}</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.id} className={busyId === row.id ? 'row-busy' : undefined} data-testid="trash-row" data-entity={row.entity}>
                  <td className="crm-stack-main">
                    {/* .cell-name va en un span: en la celda la volvía inline-block y la sacaba de la fila. */}
                    <span className="cell-name" title={row.label || undefined}>
                      {row.label || t('trash.untitled')}
                    </span>
                    {row.mergedInto && (
                      <span className="muted cell-sub trash-merged">
                        {' '}
                        {t('trash.mergedInto')}{' '}
                        {row.mergedInto.private ? (
                          <PrivateRecord label={t('common.privateRecord')} />
                        ) : row.mergedInto.name && row.mergedInto.id ? (
                          <Link href={`${RECORD_PATH[row.entity]}/${row.mergedInto.id}`}>{row.mergedInto.name}</Link>
                        ) : (
                          '—'
                        )}
                      </span>
                    )}
                  </td>
                  <td className="muted crm-stack-state">{t(`trash.entity.${row.entity}`)}</td>
                  <td className="muted cell-sub" data-label={t('trash.col.owner')}>
                    {row.owner || '—'}
                  </td>
                  <td className="muted cell-sub trash-by" data-label={t('trash.col.deletedBy')} title={row.deletedBy || undefined}>
                    {row.deletedBy || '—'}
                  </td>
                  <td className="num muted cell-date" data-label={t('trash.col.deletedAt')}>
                    {row.deletedAt}
                  </td>
                  <td className="num muted" data-label={t('trash.col.left')}>
                    {t('trash.daysLeft', { count: row.daysLeft })}
                  </td>
                  <td className="cell-actions trash-actions crm-row-actions">
                    {confirmId === row.id ? (
                      <>
                        <span className="muted">{t('trash.purgeConfirm')}</span>
                        <button
                          type="button"
                          className="btn btn-danger btn-sm"
                          disabled={busyId !== null}
                          onClick={() => purge({ ids: [row.id] })}
                        >
                          {t('common.yes')}
                        </button>
                        <button type="button" className="btn btn-ghost btn-sm" onClick={() => setConfirmId(null)}>
                          {t('common.no')}
                        </button>
                      </>
                    ) : (
                      <>
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          disabled={busyId !== null}
                          onClick={() => restore(row)}
                          data-testid="trash-restore"
                        >
                          {t('trash.restore')}
                        </button>
                        {canPurge && (
                          <button type="button" className="btn btn-ghost btn-sm" onClick={() => setConfirmId(row.id)}>
                            {t('trash.purge')}
                          </button>
                        )}
                      </>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
