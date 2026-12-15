'use client';

import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { useTranslations } from 'next-intl';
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
 * export (un CSV con sus columnas) y tickets el suyo (CSV o Excel). Leads y
 * objetos propios (`obj:<id>`) bajan sus columnas de export con los filtros,
 * la búsqueda y el orden del listado (lib/crm-export-records.ts).
 */
export default function ExportViewButton({
  entity,
  columns,
}: {
  entity: 'contacts' | 'companies' | 'deals' | 'meetings' | 'tickets' | 'leads' | `obj:${string}`;
  columns?: string[];
}) {
  const t = useTranslations('crm.listBar');
  const params = useSearchParams();
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ kind: 'info' | 'error'; text: string } | null>(null);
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
  // Reuniones tienen su propio export (sus columnas y sus filtros de fechas).
  const href = entity === 'meetings' ? `/api/crm/meetings/export?${new URLSearchParams({ list: list.toString() }).toString()}` : hrefFor('csv');

  function onLinkClick(e: React.MouseEvent<HTMLAnchorElement>, target: string, after?: () => void) {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
    e.preventDefault();
    after?.();
    void download(target);
  }

  async function download(href: string) {
    if (busy) return;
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
      setNotice({ kind: 'info', text: t('exportTruncated', { cap: count.toLocaleString(), total: total.toLocaleString() }) });
    }
  }

  const icon = (
    <>
      <CrmIcon name="download" size={13} />
      <span>{busy ? t('exportPreparing') : t('exportView')}</span>
    </>
  );

  return (
    <span className="export-view-wrap" ref={wrapRef}>
      {entity === 'meetings' ? (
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
          <span>{notice.text}</span>
          <button type="button" className="icon-btn" onClick={() => setNotice(null)} aria-label={t('exportNoticeClose')} title={t('exportNoticeClose')}>
            <CrmIcon name="x" size={12} />
          </button>
        </span>
      )}
    </span>
  );
}
