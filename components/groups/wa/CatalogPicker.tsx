'use client';

import { useEffect, useMemo, useState } from 'react';
import { useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';
import { Modal } from '../dialog-kit';
import { CatalogThumb } from './CatalogPanel';
import { catalogMatches, type CatalogApi, type CatalogProductDto } from './catalog-client';
import '@/styles/wa-catalog.css';

/**
 * Adjuntar › Catálogo, en Lines y en Inbox: elegir un producto del catálogo (con búsqueda) para mandarlo en el chat,
 * como el catálogo de WhatsApp Business. Cada app hace lo suyo con el elegido (la foto a la bandeja con el pie).
 */
export default function CatalogPicker({
  open,
  api,
  manageHref,
  onClose,
  onPick,
}: {
  open: boolean;
  api: CatalogApi;
  /** Dónde se arma el catálogo (Ajustes de cada app). */
  manageHref: string;
  onClose: () => void;
  onPick: (p: CatalogProductDto) => void;
}) {
  const t = useTranslations('groups.wa.catalog');
  const [list, setList] = useState<CatalogProductDto[] | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [q, setQ] = useState('');

  useEffect(() => {
    if (!open) return;
    setQ('');
    setLoadError(false);
    let alive = true;
    void fetch(api, { credentials: 'same-origin' })
      .then(async (r) => {
        if (!r.ok) throw new Error('load');
        const products = ((await r.json()) as { products: CatalogProductDto[] }).products;
        if (alive) setList(products);
      })
      .catch(() => alive && setLoadError(true));
    return () => {
      alive = false;
    };
  }, [open, api]);

  const shown = useMemo(() => (list ?? []).filter((p) => catalogMatches(p, q)), [list, q]);

  return (
    <Modal
      open={open}
      title={t('pickTitle')}
      onClose={onClose}
      onSubmit={() => {
        // Enter en la búsqueda con un solo resultado lo manda.
        if (shown.length === 1) onPick(shown[0]!);
      }}
      foot={
        <>
          <Link href={manageHref} className="btn btn-ghost wa-catalog-manage" data-testid="catalog-manage">
            {t('manage')}
          </Link>
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            {t('cancel')}
          </button>
        </>
      }
    >
      <div className="ui-fields wa-catalog-pick" data-testid="catalog-picker">
        {list && list.length > 0 && (
          <input
            className="input"
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            // Chrome usa Esc en un campo de búsqueda con texto para borrarlo y el diálogo no se entera: Esc cierra siempre.
            onKeyDown={(e) => {
              if (e.key !== 'Escape') return;
              e.preventDefault();
              onClose();
            }}
            placeholder={t('search')}
            aria-label={t('search')}
            data-testid="catalog-search"
          />
        )}
        {loadError ? (
          <p className="ui-error" role="alert">
            {t('loadError')}
          </p>
        ) : list === null ? (
          <div className="ui-loading-stack" aria-busy="true" aria-label={t('loading')}>
            <div className="ui-skeleton ui-skeleton-row" />
            <div className="ui-skeleton ui-skeleton-row" />
          </div>
        ) : list.length === 0 ? (
          <p className="ui-help" data-testid="catalog-pick-empty">
            {t('pickEmpty')}
          </p>
        ) : shown.length === 0 ? (
          <p className="ui-help">{t('noResults')}</p>
        ) : (
          <ul className="wa-catalog-list is-pick" aria-label={t('title')}>
            {shown.map((p) => (
              <li key={p.id}>
                <button type="button" className="wa-catalog-row is-pick" onClick={() => onPick(p)} data-testid="catalog-pick">
                  <CatalogThumb api={api} product={p} size={44} />
                  <span className="wa-catalog-main">
                    <span className="wa-catalog-name">{p.name}</span>
                    {p.price && <span className="wa-catalog-price">{p.price}</span>}
                    {p.description && <span className="wa-catalog-desc">{p.description}</span>}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Modal>
  );
}
