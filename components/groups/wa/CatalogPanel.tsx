'use client';

import { useCallback, useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import SavedMediaField, { appendSavedMedia, type SavedMediaValue } from '@/components/ui/SavedMediaField';
import { Modal } from '../dialog-kit';
import { catalogPhotoUrl, type CatalogApi, type CatalogProductDto } from './catalog-client';
import '@/styles/wa-catalog.css';

type Draft = { name: string; price: string; description: string; link: string };
const EMPTY: Draft = { name: '', price: '', description: '', link: '' };

/** El texto de un error de la ruta del catálogo. */
export function useCatalogError() {
  const t = useTranslations('groups.wa.catalog.errors');
  return useCallback((code: string | null | undefined) => (code && t.has(code) ? t(code) : t('generic')), [t]);
}

/** La foto chica de un producto (o un recuadro vacío). */
export function CatalogThumb({ api, product, size = 48 }: { api: CatalogApi; product: CatalogProductDto; size?: number }) {
  return product.media ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img className="wa-catalog-thumb" src={catalogPhotoUrl(api, product)} alt="" width={size} height={size} loading="lazy" style={{ width: size, height: size }} />
  ) : (
    <span className="wa-catalog-thumb is-empty" aria-hidden="true" style={{ width: size, height: size }}>
      <svg viewBox="0 0 24 24" width={size / 2} height={size / 2} fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
        <path d="M4 9h16l-1 10H5L4 9Z" />
        <path d="M8 9V7a4 4 0 0 1 8 0v2" />
      </svg>
    </span>
  );
}

/**
 * El catálogo de productos en Ajustes (Lines: el del workspace; Inbox: el de la persona), como el de WhatsApp Business:
 * la lista con foto, nombre y precio, y Agregar, Editar y Borrar en un diálogo (nombre, precio, descripción, link y
 * foto). En el chat se manda desde Adjuntar › Catálogo (CatalogPicker).
 */
export default function CatalogPanel({ api }: { api: CatalogApi }) {
  const t = useTranslations('groups.wa.catalog');
  const errText = useCatalogError();
  const [list, setList] = useState<CatalogProductDto[] | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [edit, setEdit] = useState<CatalogProductDto | 'new' | null>(null);
  const [removing, setRemoving] = useState<CatalogProductDto | null>(null);
  const [draft, setDraft] = useState<Draft>(EMPTY);
  const [media, setMedia] = useState<SavedMediaValue>({ current: null, picked: null });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setLoadError(false);
    try {
      const r = await fetch(api, { credentials: 'same-origin' });
      if (!r.ok) throw new Error('load');
      setList(((await r.json()) as { products: CatalogProductDto[] }).products);
    } catch {
      setLoadError(true);
    }
  }, [api]);
  useEffect(() => {
    void load();
  }, [load]);

  function open(p: CatalogProductDto | 'new') {
    setEdit(p);
    setError('');
    setDraft(p === 'new' ? EMPTY : { name: p.name, price: p.price, description: p.description, link: p.link });
    setMedia({ current: p !== 'new' && p.media ? { name: p.media.name, size: p.media.size } : null, picked: null });
  }

  async function save() {
    if (!edit || !draft.name.trim()) return;
    setSaving(true);
    setError('');
    const form = new FormData();
    if (edit !== 'new') form.append('id', edit.id);
    for (const [k, v] of Object.entries(draft)) form.append(k, v);
    appendSavedMedia(form, media, edit !== 'new' && !!edit.media);
    try {
      const r = await fetch(api, { method: 'POST', body: form, credentials: 'same-origin' });
      const json = (await r.json().catch(() => ({}))) as CatalogProductDto & { error?: string };
      if (!r.ok) return setError(errText(json.error));
      setList((l) => [...(l ?? []).filter((x) => x.id !== json.id), json].sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' })));
      setEdit(null);
    } catch {
      setError(errText('generic'));
    } finally {
      setSaving(false);
    }
  }

  async function remove() {
    if (!removing) return;
    const id = removing.id;
    const r = await fetch(`${api}?id=${encodeURIComponent(id)}`, { method: 'DELETE', credentials: 'same-origin' }).catch(() => null);
    setRemoving(null);
    if (r?.ok) setList((l) => (l ?? []).filter((x) => x.id !== id));
    else setError(errText(r ? 'not_found' : 'generic'));
  }

  return (
    <section className="wa-catalog" aria-labelledby="wa-catalog-h" data-testid="catalog-panel">
      <div className="wa-catalog-head">
        <h2 className="wa-catalog-h" id="wa-catalog-h">
          {t('title')}
        </h2>
        <button type="button" className="btn btn-secondary btn-sm" onClick={() => open('new')} data-testid="catalog-add">
          {t('add')}
        </button>
      </div>
      <p className="ui-help">{t(api === '/api/inbox/catalog' ? 'introInbox' : 'introLines')}</p>
      {list === null && !loadError ? (
        <div className="ui-loading-stack" aria-busy="true" aria-label={t('loading')}>
          <div className="ui-skeleton ui-skeleton-row" />
          <div className="ui-skeleton ui-skeleton-row" />
        </div>
      ) : loadError ? (
        <p className="ui-error" role="alert">
          {t('loadError')}{' '}
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => void load()}>
            {t('retry')}
          </button>
        </p>
      ) : list && list.length === 0 ? (
        <p className="ui-help" data-testid="catalog-empty">
          {t('empty')}
        </p>
      ) : (
        <ul className="wa-catalog-list" aria-label={t('title')} data-testid="catalog-list">
          {list!.map((p) => (
            <li key={p.id} className="wa-catalog-row" data-testid="catalog-row">
              <CatalogThumb api={api} product={p} />
              <span className="wa-catalog-main">
                <span className="wa-catalog-name" title={p.name}>
                  {p.name}
                </span>
                {p.price && <span className="wa-catalog-price">{p.price}</span>}
                {p.description && <span className="wa-catalog-desc">{p.description}</span>}
              </span>
              <span className="wa-catalog-actions">
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => open(p)} aria-label={t('editLabel', { name: p.name })} data-testid="catalog-edit">
                  {t('edit')}
                </button>
                <button type="button" className="btn btn-ghost btn-sm gr-danger" onClick={() => setRemoving(p)} aria-label={t('deleteLabel', { name: p.name })} data-testid="catalog-delete">
                  {t('delete')}
                </button>
              </span>
            </li>
          ))}
        </ul>
      )}
      {error && !edit && (
        <p className="ui-error" role="alert">
          {error}
        </p>
      )}
      <Modal
        open={!!edit}
        title={edit === 'new' ? t('newTitle') : t('editTitle')}
        onClose={() => !saving && setEdit(null)}
        onSubmit={() => void save()}
        busy={saving}
        foot={
          <>
            <button type="button" className="btn btn-ghost" onClick={() => setEdit(null)} disabled={saving}>
              {t('cancel')}
            </button>
            <button type="submit" className="btn btn-primary" disabled={!draft.name.trim() || saving} aria-busy={saving || undefined} data-testid="catalog-save">
              {t('save')}
            </button>
          </>
        }
      >
        <div className="ui-fields" data-testid="catalog-form">
          <label className="ui-field">
            <span className="label">{t('name')}</span>
            <input className="input" required maxLength={120} value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} data-testid="catalog-name" />
          </label>
          <label className="ui-field">
            <span className="label">{t('price')}</span>
            <input className="input" maxLength={40} value={draft.price} placeholder={t('pricePlaceholder')} onChange={(e) => setDraft({ ...draft, price: e.target.value })} data-testid="catalog-price" />
          </label>
          <label className="ui-field">
            <span className="label">{t('description')}</span>
            <textarea className="textarea" rows={3} maxLength={1000} value={draft.description} onChange={(e) => setDraft({ ...draft, description: e.target.value })} data-testid="catalog-description" />
          </label>
          <label className="ui-field">
            <span className="label">{t('link')}</span>
            <input className="input" type="text" inputMode="url" maxLength={500} value={draft.link} placeholder={t('linkPlaceholder')} onChange={(e) => setDraft({ ...draft, link: e.target.value })} data-testid="catalog-link" />
          </label>
          <div className="ui-field">
            <span className="label">{t('photo')}</span>
            <SavedMediaField value={media} onChange={setMedia} onError={setError} testId="catalog-photo" accept="image/*" addLabel={t('photoAdd')} help={t('photoHelp')} />
          </div>
          {error && (
            <p className="ui-error" role="alert">
              {error}
            </p>
          )}
        </div>
      </Modal>
      <Modal
        open={!!removing}
        title={t('deleteTitle')}
        onClose={() => setRemoving(null)}
        onSubmit={() => void remove()}
        foot={
          <>
            <button type="button" className="btn btn-ghost" onClick={() => setRemoving(null)}>
              {t('cancel')}
            </button>
            <button type="submit" className="btn btn-danger" data-testid="catalog-delete-confirm">
              {t('delete')}
            </button>
          </>
        }
      >
        <p className="wa-catalog-confirm">{removing ? t('deleteBody', { name: removing.name }) : ''}</p>
      </Modal>
    </section>
  );
}
