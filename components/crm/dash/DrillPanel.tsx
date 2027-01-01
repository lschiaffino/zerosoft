'use client';

import { useEffect, useRef, useState } from 'react';
import type { useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';
import { useCrmPropertyLabel } from '../CrmViewer';
import { drillEntity, drillStatusProperty } from './drillHeads';
import type { DrillRecordObject, DrillResult, DrillRow, DrillSegment, ValueFormat } from '@/lib/crm-dashboard-library';

type T = ReturnType<typeof useTranslations<'crm'>>;

export type PreviewTarget = { type: 'contact' | 'company' | 'deal'; id: string };

/** Un drill abierto: el del tile de un dashboard (widgetId) o el del constructor de reportes. */
export interface DrillState {
  widgetId: string;
  segment: DrillSegment;
  title: string;
  subtitle: string | null;
  status: 'loading' | 'error' | 'ready';
  result?: DrillResult;
  returnFocus: HTMLElement | null;
}

export function RecordLink({ row, onPreview }: { row: DrillRow; onPreview: (p: PreviewTarget) => void }) {
  const name = row.name || '…';
  if (row.previewType && row.previewId) {
    const target: PreviewTarget = { type: row.previewType, id: row.previewId };
    return (
      <button type="button" className="cdb-rec-name" data-testid="cdb-record" onClick={() => onPreview(target)}>
        {name}
      </button>
    );
  }
  if (row.href) {
    return (
      <Link href={row.href} className="cdb-rec-name" data-testid="cdb-record">
        {name}
      </Link>
    );
  }
  return <span className="cdb-rec-name">{name}</span>;
}

/** Panel con los registros detrás de un segmento (dashboards y constructor de reportes). */
export default function DrillPanel({
  t,
  drill,
  previewOpen,
  fmtValue,
  fmtDate,
  statusLabel,
  onPreview,
  onObject,
  onClose,
}: {
  t: T;
  drill: DrillState;
  /** Reportes propios: ver los registros de un objeto asociado del mismo segmento. */
  onObject: (object: DrillRecordObject) => void;
  previewOpen: boolean;
  fmtValue: (n: number, f?: ValueFormat) => string;
  fmtDate: (iso: string | null) => string;
  statusLabel: (r: DrillRow) => string;
  onPreview: (p: PreviewTarget) => void;
  onClose: () => void;
}) {
  const closeBtn = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const previewRef = useRef(previewOpen);
  previewRef.current = previewOpen;
  useEffect(() => {
    closeBtn.current?.focus();
  }, []);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      // Con la vista previa de un registro abierta, Esc cierra solo esa.
      if (previewRef.current) return;
      if (e.key === 'Escape') onClose();
      if (e.key !== 'Tab') return;
      const items = Array.from(panel.current?.querySelectorAll<HTMLElement>('a[href], button:not([disabled])') ?? []);
      if (!items.length) return;
      const first = items[0];
      const last = items[items.length - 1];
      const at = document.activeElement;
      if (e.shiftKey && (at === first || !panel.current?.contains(at))) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && (at === last || !panel.current?.contains(at))) {
        e.preventDefault();
        first.focus();
      }
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [onClose]);
  const res = drill.result;
  // El selector queda mientras carga el objeto nuevo (el último resultado dice cuáles hay).
  const [objects, setObjects] = useState<DrillRecordObject[]>([]);
  useEffect(() => {
    // Un reporte de actividades no cambia de objeto (sus asociados no son una lista de registros del segmento).
    if (res?.objects && !res.objects.includes('activity')) setObjects(res.objects.filter((o): o is DrillRecordObject => o !== 'activity'));
  }, [res]);
  const shownObject = drill.segment.object ?? res?.object;
  // Las columnas con el nombre propio de la propiedad del objeto que se ve (Ajustes › Datos), si tiene;
  // la de estado, según lo que traen las filas (etapa, lifecycle u origen).
  const customLabel = useCrmPropertyLabel();
  const entity = drillEntity(res?.object);
  const statusProp = drillStatusProperty(res?.object, res?.rows[0]?.statusKind);
  const statusHead =
    (statusProp && customLabel(...statusProp)) ??
    (res?.object === 'deal' || res?.object === 'ticket'
      ? t('dash.drill.cols.stage')
      : res?.object === 'activity'
        ? t('dash.drill.cols.type')
        : res?.object === 'company'
          ? t('dash.drill.cols.lifecycle')
          : t('dash.drill.cols.status'));
  const amountHead = customLabel('deals', 'amount') ?? t('dash.drill.cols.amount');
  const ownerHead = (entity && customLabel(entity, 'ownerId')) ?? t('dash.drill.cols.owner');
  return (
    <div
      className="cdb-drill-overlay"
      onPointerDown={(e) => {
        if (e.target === e.currentTarget && !previewRef.current) onClose();
      }}
    >
      <div className="cdb-drill" ref={panel} role="dialog" aria-modal="true" aria-label={drill.title} data-testid="cdb-drill">
        <div className="cdb-drill-head">
          <div className="cdb-drill-titles">
            <h2 className="cdb-drill-title">{drill.title}</h2>
            {drill.subtitle && <p className="cdb-tile-sub">{drill.subtitle}</p>}
            {res && (
              <p className="cdb-drill-count" data-testid="cdb-drill-count">
                {t('dash.tile.records', { count: res.total })}
                {res.sum !== null ? ` · ${t('dash.drill.sum')}: ${fmtValue(res.sum, 'money')}` : ''}
              </p>
            )}
          </div>
          <button ref={closeBtn} type="button" className="btn btn-sm btn-ghost" onClick={onClose}>
            {t('dash.drill.close')}
          </button>
        </div>
        {objects.length > 1 && (
          <div className="btn-group cdb-drill-objects" role="group" aria-label={t('dash.drill.objectsLabel')} data-testid="cdb-drill-objects">
            {objects.map((o) => (
              <button
                key={o}
                type="button"
                className="btn btn-secondary btn-sm"
                aria-pressed={shownObject === o}
                disabled={drill.status === 'loading'}
                onClick={() => {
                  if (shownObject !== o) onObject(o);
                }}
                data-testid={`cdb-drill-object-${o}`}
              >
                {t(`dash.drill.objects.${o}`)}
              </button>
            ))}
          </div>
        )}
        <div className="cdb-drill-body">
          {drill.status === 'loading' && (
            <div className="cdb-skeleton" aria-busy="true" aria-label={t('dash.tile.loading')}>
              <span />
              <span />
              <span />
            </div>
          )}
          {drill.status === 'error' && <p className="cdb-empty">{t('dash.tile.error')}</p>}
          {res && !res.rows.length && <p className="cdb-empty">{t('dash.drill.empty')}</p>}
          {res && res.rows.length > 0 && (
            <table className="table cdb-drill-table">
              <thead>
                <tr>
                  <th scope="col">{t('dash.drill.cols.name')}</th>
                  {res.object === 'deal' && (
                    <th scope="col" className="num">
                      {amountHead}
                    </th>
                  )}
                  <th scope="col">{statusHead}</th>
                  <th scope="col" className="cdb-col-owner">
                    {ownerHead}
                  </th>
                  <th scope="col">{t('dash.drill.cols.date')}</th>
                </tr>
              </thead>
              <tbody>
                {res.rows.map((r) => (
                  <tr key={r.id}>
                    <td>
                      <RecordLink row={r} onPreview={onPreview} />
                    </td>
                    {res.object === 'deal' && <td className="num">{r.amount !== null ? fmtValue(r.amount, 'money') : ''}</td>}
                    <td>{statusLabel(r)}</td>
                    <td className="cdb-col-owner">{r.owner ?? ''}</td>
                    <td className="cdb-nowrap">{fmtDate(r.date)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {res?.truncated && <p className="cdb-muted">{t('dash.drill.truncated', { count: res.rows.length })}</p>}
        </div>
      </div>
    </div>
  );
}
