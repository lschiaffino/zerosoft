'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { useRouter } from '@/i18n/navigation';
import { formatMoney } from '@/lib/crm-money';
import { ProductModal, type ProductFolderOption, type ProductFormValue } from './ProductQuickCreate';

interface ProductsTableProps {
  rows: Array<ProductFormValue & { id: string; folder_name?: string | null }>;
  /** Carpetas del catálogo (para el selector del modal). */
  folders?: ProductFolderOption[];
  /** En Todos se ve la carpeta de cada producto; dentro de una carpeta, no hace falta. */
  showFolder?: boolean;
  locale: string;
  defaultCurrency: string;
  /** Dueño y admins: editar, archivar y borrar. El resto solo lo consulta. */
  canEdit?: boolean;
}

/** Catálogo: fila clickeable abre el modal de edición; archivar y borrar en la fila. */
export default function ProductsTable({
  rows,
  locale,
  defaultCurrency,
  canEdit = false,
  folders = [],
  showFolder = false,
}: ProductsTableProps) {
  const t = useTranslations('crm');
  const router = useRouter();
  const [editing, setEditing] = useState<ProductFormValue | null>(null);
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  async function patch(id: string, body: Record<string, unknown>) {
    setBusyId(id);
    await fetch(`/api/crm/products/${id}`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    }).catch(() => null);
    setBusyId(null);
    router.refresh();
  }

  async function remove(id: string) {
    setBusyId(id);
    await fetch(`/api/crm/products/${id}`, { method: 'DELETE' }).catch(() => null);
    setBusyId(null);
    setConfirmId(null);
    router.refresh();
  }

  return (
    <>
      <div className="table-wrap">
        <table className="table crm-table prod-table">
          <thead>
            <tr>
              <th>{t('products.table.name')}</th>
              {showFolder && folders.length > 0 && <th className="prod-col-opt">{t('products.table.folder')}</th>}
              <th className="prod-col-opt prod-col-narrow">{t('products.table.sku')}</th>
              <th className="num">{t('products.table.price')}</th>
              <th className="num prod-col-opt prod-col-narrow">{t('products.table.unitCost')}</th>
              <th className="num prod-col-opt">{t('products.table.margin')}</th>
              <th className="prod-col-opt">{t('products.table.recurring')}</th>
              <th className="num prod-col-opt prod-col-narrow">{t('products.table.tax')}</th>
              <th className="prod-status-cell">{t('products.table.status')}</th>
              {canEdit && <th aria-label={t('common.actions')} />}
            </tr>
          </thead>
          <tbody>
            {rows.map((p) => (
              <tr key={p.id} className={busyId === p.id ? 'row-busy' : undefined} data-testid="product-row" data-id={p.id}>
                <td className="prod-name-cell">
                  {canEdit ? (
                    <button type="button" className="prod-name" onClick={() => setEditing(p)}>
                      {p.name}
                    </button>
                  ) : (
                    <span className="prod-name prod-name-static">{p.name}</span>
                  )}
                  {p.description && <span className="muted prod-desc">{p.description}</span>}
                  {!p.active && <span className="crm-dot-status is-dim prod-status-inline">{t('products.archived')}</span>}
                </td>
                {showFolder && folders.length > 0 && (
                  <td className="muted prod-col-opt prod-folder" title={p.folder_name || undefined} data-testid="product-folder-cell" data-folder={p.folder_id ?? ''}>
                    {p.folder_name || '—'}
                  </td>
                )}
                <td className="mono muted prod-col-opt prod-col-narrow prod-sku" title={p.sku || undefined}>{p.sku || '—'}</td>
                <td className="mono num">
                  {formatMoney(p.price, p.currency, locale, true)}
                  {p.prices && Object.keys(p.prices).length > 0 && (
                    <span className="prod-other-prices muted" data-testid="product-other-prices">
                      {Object.entries(p.prices).map(([c, v]) => (
                        <span key={c}>{formatMoney(v, c, locale, true)}</span>
                      ))}
                    </span>
                  )}
                </td>
                <td className="mono num muted prod-col-opt prod-col-narrow">{p.unit_cost != null ? formatMoney(p.unit_cost, p.currency, locale, true) : '—'}</td>
                {(() => {
                  // Margen sobre el precio, como en HubSpot; sin costo cargado, nada.
                  const pct = p.unit_cost != null && p.price > 0 ? Math.round(((p.price - p.unit_cost) / p.price) * 1000) / 10 : null;
                  return (
                    <td className="mono num muted prod-col-opt" data-testid="product-margin" data-pct={pct ?? ''}>
                      {pct !== null ? `${pct}%` : '—'}
                    </td>
                  );
                })()}
                <td className="muted prod-col-opt">{t(`enums.recurring.${p.recurring}`)}</td>
                <td className="mono num muted prod-col-opt prod-col-narrow">{p.tax_pct ? `${p.tax_pct}%` : '—'}</td>
                <td className="prod-status-cell">
                  <span className={`crm-dot-status ${p.active ? 'is-ok' : 'is-dim'}`}>
                    {p.active ? t('products.active') : t('products.archived')}
                  </span>
                </td>
                {canEdit && (
                <td className="prod-actions-cell">
                  <div className="prod-actions">
                  {confirmId === p.id ? (
                    <>
                      <button type="button" className="link-btn danger" onClick={() => remove(p.id)} data-testid="product-delete-confirm">
                        {t('products.confirmDelete')}
                      </button>
                      <button type="button" className="link-btn" onClick={() => setConfirmId(null)}>
                        {t('common.cancel')}
                      </button>
                    </>
                  ) : (
                    <>
                      <button type="button" className="link-btn" onClick={() => patch(p.id, { active: !p.active })}>
                        {p.active ? t('products.archive') : t('products.unarchive')}
                      </button>
                      <button type="button" className="link-btn" onClick={() => setConfirmId(p.id)} data-testid="product-delete">
                        {t('common.delete')}
                      </button>
                    </>
                  )}
                  </div>
                </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {editing && (
        <ProductModal product={editing} defaultCurrency={defaultCurrency} folders={folders} onClose={() => setEditing(null)} />
      )}
    </>
  );
}
