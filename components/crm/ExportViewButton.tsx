'use client';

import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';
import CrmIcon from './CrmIcon';
import TimelineMenu from './TimelineMenu';
import { useIndexColumns } from './EditColumns';

/**
 * "Exportar la vista" (solo admins, como el export de siempre): baja en CSV o
 * en Excel todo lo que el listado muestra con sus filtros, su orden y sus
 * columnas (en el orden de la tabla, con nombres en lugar de ids), no solo la
 * página. Manda el estado del listado (la URL) y las columnas, y el server lo
 * vuelve a evaluar con el alcance y los permisos de quien exporta. La descarga
 * pasa por fetch para leer si la vista pasó el tope (10.000 filas) y avisarlo;
 * sin JavaScript, el link baja el archivo igual. Reuniones tienen su propio
 * export (un CSV con sus columnas) y tickets el suyo (CSV o Excel); los dos
 * también ofrecen la vista entera por mail. Leads y
 * objetos propios (`obj:<id>`) bajan sus columnas de export con los filtros,
 * la búsqueda y el orden del listado (lib/crm-export-records.ts).
 *
 * Una vista de más de 10.000 filas baja las primeras y el aviso ofrece el
 * archivo completo por mail (lib/crm-export-jobs.ts): se arma en segundo plano
 * y queda también en CRM › Exports.
 */
interface Notice {
  kind: 'info' | 'error';
  text: string;
  /** La vista pasó el tope: ofrece mandar este total por mail. */
  mailTotal?: number;
  /** Export por mail pedido: link a CRM › Exports. */
  jobId?: string;
}

export default function ExportViewButton({
  entity,
  columns,
}: {
  entity: 'contacts' | 'companies' | 'deals' | 'meetings' | 'calls' | 'tickets' | 'leads' | `obj:${string}`;
  columns?: string[];
}) {
  const t = useTranslations('crm.listBar');
  const params = useSearchParams();
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [queueing, setQueueing] = useState(false);
  /** Formato de la última descarga: el export por mail sale en el mismo. */
  const lastFormat = useRef<'csv' | 'xlsx'>('csv');
  const wrapRef = useRef<HTMLSpanElement>(null);
  // El aviso se cierra con Esc, con un clic afuera o con su botón.
  useEffect(() => {
    if (!notice) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setNotice(null);
    };
    const onDown = (e: PointerEvent) => {
      if (e.target instanceof Node && wrapRef.current?.contains(e.target)) return;
      setNotice(null);
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('pointerdown', onDown, true);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('pointerdown', onDown, true);
    };
  }, [notice]);
  const cols = useIndexColumns();
  const list = new URLSearchParams(params.toString());
  list.delete('page');
  list.delete('per');
  const hrefFor = (format: 'csv' | 'xlsx') =>
    // Tickets tienen su propio export (sus columnas, en el orden de la tabla).
    entity === 'tickets'
      ? `/api/crm/tickets/export?${new URLSearchParams({ format, list: list.toString(), ...(columns?.length ? { columns: columns.join(',') } : {}) }).toString()}`
      : entity === 'leads' || entity.startsWith('obj:')
        ? `/api/crm/export?${new URLSearchParams({ entity, format, list: list.toString() }).toString()}`
        : `/api/crm/export?${new URLSearchParams({ entity, format, list: list.toString(), ...(cols?.order.length ? { columns: cols.order.join(',') } : { layout: 'readable' }) }).toString()}`;
  // Reuniones y llamadas tienen su propio export (sus columnas y sus filtros de fechas), solo en CSV.
  const ownCsv = entity === 'meetings' || entity === 'calls';
  const href = ownCsv ? `/api/crm/${entity}/export?${new URLSearchParams({ list: list.toString() }).toString()}` : hrefFor('csv');

  function onLinkClick(e: React.MouseEvent<HTMLAnchorElement>, target: string, after?: () => void) {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
    e.preventDefault();
    after?.();
    void download(target);
  }

  async function download(href: string) {
    if (busy) return;
    lastFormat.current = href.includes('format=xlsx') ? 'xlsx' : 'csv';
    setBusy(true);
    setNotice(null);
    const res = await fetch(href).catch(() => null);
    if (!res?.ok) {
      setBusy(false);
      setNotice({ kind: 'error', text: t('exportError') });
      return;
    }
    const blob = await res.blob();
    const name = /filename="([^"]+)"/.exec(res.headers.get('content-disposition') ?? '')?.[1] ?? `crm-${entity}.${href.includes('format=xlsx') ? 'xlsx' : 'csv'}`;
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    setBusy(false);
    const total = Number(res.headers.get('x-export-total') ?? '');
    const count = Number(res.headers.get('x-export-count') ?? '');
    if (Number.isFinite(total) && Number.isFinite(count) && total > count) {
      const values = { cap: count.toLocaleString(), total: total.toLocaleString() };
      // Todas las vistas (también tickets y reuniones): el resto, por mail.
      setNotice({ kind: 'info', text: t('exportTruncatedMail', values), mailTotal: total });
    }
  }

  /** Pide el export completo de la vista: llega por mail y queda en CRM › Exports. */
  async function emailAll(total: number) {
    if (queueing) return;
    setQueueing(true);
    const body = {
      entity,
      format: lastFormat.current,
      list: list.toString(),
      // Tickets mandan las columnas de su tabla; reuniones, leads y objetos propios salen con las suyas.
      ...(entity === 'tickets'
        ? columns?.length
          ? { columns }
          : {}
        : !ownCsv && entity !== 'leads' && !entity.startsWith('obj:') && cols?.order.length
          ? { columns: cols.order }
          : {}),
    };
    const res = await fetch('/api/crm/export/jobs', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }).catch(() => null);
    setQueueing(false);
    const data = res?.ok ? ((await res.json().catch(() => null)) as { job?: { id: string } } | null) : null;
    if (!data?.job) {
      setNotice({ kind: 'error', text: t(res?.status === 429 ? 'exportQueueTooMany' : 'exportQueueError') });
      return;
    }
    setNotice({ kind: 'info', text: t('exportQueued', { total: total.toLocaleString() }), jobId: data.job.id });
  }

  const icon = (
    <>
      <CrmIcon name="download" size={13} />
      <span>{busy ? t('exportPreparing') : t('exportView')}</span>
    </>
  );

  return (
    <span className="export-view-wrap" ref={wrapRef}>
      {ownCsv ? (
        <a
          className="column-toggle-btn export-view-btn"
          href={href}
          download
          onClick={(e) => onLinkClick(e, href)}
          aria-busy={busy || undefined}
          data-testid="export-view"
          title={t('exportViewHint')}
        >
          {icon}
        </a>
      ) : (
        <TimelineMenu label={t('exportView')} button={icon} buttonClassName="column-toggle-btn export-view-btn" align="end" testId="export-view">
          {(close) =>
            (['csv', 'xlsx'] as const).map((format) => (
              <a
                key={format}
                role="menuitem"
                className="atl-menu-item export-view-item"
                href={hrefFor(format)}
                download
                onClick={(e) => onLinkClick(e, hrefFor(format), close)}
                data-testid={`export-view-${format}`}
              >
                <span>
                  {t(format === 'csv' ? 'exportCsv' : 'exportXlsx')}
                  <span className="atl-menu-hint">{t(format === 'csv' ? 'exportCsvHint' : 'exportXlsxHint')}</span>
                </span>
              </a>
            ))
          }
        </TimelineMenu>
      )}
      {notice && (
        <span className={`export-view-notice${notice.kind === 'error' ? ' is-error' : ''}`} role={notice.kind === 'error' ? 'alert' : 'status'} data-testid="export-view-notice">
          <span className="export-view-notice-body">
            <span>{notice.text}</span>
            {notice.mailTotal !== undefined && (
              <button
                type="button"
                className="btn btn-sm export-view-mail"
                onClick={() => void emailAll(notice.mailTotal!)}
                disabled={queueing}
                aria-busy={queueing || undefined}
                data-testid="export-view-mail"
              >
                {t('exportEmailAll', { total: notice.mailTotal.toLocaleString() })}
              </button>
            )}
            {notice.jobId && (
              <Link href={{ pathname: '/app/crm/exports', query: { job: notice.jobId } }} className="export-view-jobs-link" data-testid="export-view-jobs">
                {t('exportQueuedOpen')}
              </Link>
            )}
          </span>
          <button type="button" className="icon-btn" onClick={() => setNotice(null)} aria-label={t('exportNoticeClose')} title={t('exportNoticeClose')}>
            <CrmIcon name="x" size={12} />
          </button>
        </span>
      )}
    </span>
  );
}
